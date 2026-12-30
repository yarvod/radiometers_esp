import { pickText } from '~/composables/useLocale'
import type { GnssDataSeries } from '~/types/device'
import type {
  AtmosphereResponse,
  CorrectionDay,
  CorrectionFlag,
  CorrectionReference,
  MeasurementPoint,
} from '~/types/device-data'

export type CorrectionChannel = 2 | 3
export const CORRECTION_CHANNELS: readonly CorrectionChannel[] = [2, 3]

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
export const GNSS_MAX_GAP_MS = 40 * MINUTE_MS
export const SOUNDING_MAX_GAP_MS = 180 * MINUTE_MS

/** A verdict needs a change of both 10 % and 0.1 mm on at least 3 different days. */
export const MIN_VERDICT_DAYS = 3
export const MIN_RELATIVE_CHANGE = 0.1
export const MIN_ABSOLUTE_CHANGE_MM = 0.1

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
export const finiteOrNull = (value: unknown): number | null => (isFiniteNumber(value) ? value : null)

/** Marks corrected series in CSV headers, so nobody corrects them again. The same in both languages. */
export const CORRECTED_SUFFIX = ' (корр.)'
/** The same mark in legends. */
export const correctedSuffix = () => pickText({ ru: CORRECTED_SUFFIX, en: ' (corr.)' })

/**
 * Channels whose series switch to corrected values. Such a series holds corrected
 * values only: a point without one is a gap, never a silently uncorrected value.
 */
export const correctedChannels = (points: readonly MeasurementPoint[]): Set<CorrectionChannel> => new Set(
  CORRECTION_CHANNELS.filter((channel) => (
    points.some((point) => isFiniteNumber(point[`corrected_brightness_temp${channel}`]))
  )),
)

/** One point of one channel with the PWV joined to it by timestamp. */
export type ChannelSample = {
  time: number
  flags: readonly CorrectionFlag[]
  tbRaw: number | null
  tbCorrected: number | null
  pwvRaw: number | null
  pwvCorrected: number | null
}

export const channelSamples = (
  points: readonly MeasurementPoint[],
  atmosphere: AtmosphereResponse | null | undefined,
  channel: CorrectionChannel,
): ChannelSample[] => {
  const pwvByTime = new Map<number, { raw: number | null; corrected: number | null }>()
  atmosphere?.measurement_points?.forEach((point) => {
    pwvByTime.set(Date.parse(point.timestamp), {
      raw: finiteOrNull(point[`pwv${channel}`]),
      corrected: finiteOrNull(point[`corrected_pwv${channel}`]),
    })
  })
  return points.map((point) => {
    const time = Date.parse(point.timestamp)
    const pwv = pwvByTime.get(time)
    return {
      time,
      flags: point[`correction_flags${channel}`] ?? [],
      tbRaw: finiteOrNull(point[`brightness_temp${channel}`]),
      tbCorrected: finiteOrNull(point[`corrected_brightness_temp${channel}`]),
      pwvRaw: pwv?.raw ?? null,
      pwvCorrected: pwv?.corrected ?? null,
    }
  })
}

export const channelHasData = (samples: readonly ChannelSample[]) => (
  samples.some((sample) => sample.tbRaw !== null || sample.tbCorrected !== null)
)

export type ReferenceKind = 'gnss' | 'sounding'

/** Reference PWV sorted by time, ready for binary search. */
export type ReferenceSeries = {
  key: string
  kind: ReferenceKind
  label: string
  /** Position among the series of the same kind; keeps colours stable. */
  index: number
  maxGapMs: number
  times: number[]
  values: number[]
}

const referenceSeries = (
  meta: Pick<ReferenceSeries, 'key' | 'kind' | 'label' | 'index' | 'maxGapMs'>,
  pairs: Array<[number, number | null]>,
): ReferenceSeries => {
  const sorted = pairs
    .filter((pair): pair is [number, number] => Number.isFinite(pair[0]) && pair[1] !== null)
    .sort((left, right) => left[0] - right[0])
  return { ...meta, times: sorted.map(([time]) => time), values: sorted.map(([, value]) => value) }
}

export const buildReferences = (
  gnssSeries: readonly GnssDataSeries[],
  atmosphere: AtmosphereResponse | null | undefined,
): ReferenceSeries[] => {
  const gnss = gnssSeries.map((series, index) => referenceSeries(
    { key: `gnss:${series.dataset.id}`, kind: 'gnss', label: series.dataset.name, index, maxGapMs: GNSS_MAX_GAP_MS },
    series.points.map((point) => [Date.parse(point.measured_at), finiteOrNull(point.pw_mm)]),
  ))
  const byStation = new Map<string, Array<[number, number | null]>>()
  atmosphere?.t_eff_points?.forEach((point) => {
    const value = finiteOrNull(point.pwv_profile)
    if (value === null) return
    const pairs = byStation.get(point.station_id) ?? []
    pairs.push([Date.parse(point.sounding_time), value])
    byStation.set(point.station_id, pairs)
  })
  const soundings = Array.from(byStation.entries()).map(([stationId, pairs], index) => referenceSeries(
    {
      key: `sounding:${stationId}`,
      kind: 'sounding',
      label: atmosphere?.station_labels?.[stationId] || stationId,
      index,
      maxGapMs: SOUNDING_MAX_GAP_MS,
    },
    pairs,
  ))
  return [...gnss, ...soundings]
}

/** Index of the nearest time within `maxGap`, or -1. The earlier one wins a tie. */
export const nearestIndex = (sortedTimes: readonly number[], time: number, maxGap: number): number => {
  let low = 0
  let high = sortedTimes.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sortedTimes[middle] <= time) low = middle + 1
    else high = middle
  }
  const before = low - 1
  const gapBefore = before >= 0 ? time - sortedTimes[before] : Infinity
  const gapAfter = low < sortedTimes.length ? sortedTimes[low] - time : Infinity
  if (Math.min(gapBefore, gapAfter) > maxGap) return -1
  return gapBefore <= gapAfter ? before : low
}

export const median = (values: readonly number[]): number | null => {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Error of the radiometer PWV against one reference, in mm. */
export type PwvQuality = {
  medianDifference: number | null
  medianAbsDifference: number | null
  negativeShare: number | null
}

export type ComparisonVerdict = 'better' | 'worse' | 'same' | 'few'

export type ReferenceComparison = {
  pairs: number
  /** UTC days of the reference: many points near one sounding are still one day. */
  days: number
  before: PwvQuality
  after: PwvQuality
  verdict: ComparisonVerdict
}

export type ComparisonRow = ReferenceComparison & {
  channel: CorrectionChannel
  reference: ReferenceSeries
}

const quality = (values: readonly number[], references: readonly number[]): PwvQuality => {
  const differences = values.map((value, index) => value - references[index])
  return {
    medianDifference: median(differences),
    medianAbsDifference: median(differences.map(Math.abs)),
    negativeShare: values.length ? values.filter((value) => value < 0).length / values.length : null,
  }
}

export const comparisonVerdict = (
  before: number | null,
  after: number | null,
  days: number,
): ComparisonVerdict => {
  if (before === null || after === null || days < MIN_VERDICT_DAYS) return 'few'
  const change = Math.abs(after - before)
  if (change < MIN_ABSOLUTE_CHANGE_MM || change < MIN_RELATIVE_CHANGE * before) return 'same'
  return after < before ? 'better' : 'worse'
}

export const compareWithReference = (
  samples: readonly ChannelSample[],
  reference: ReferenceSeries,
): ReferenceComparison => {
  const before: number[] = []
  const after: number[] = []
  const truth: number[] = []
  const days = new Set<number>()
  samples.forEach((sample) => {
    if (sample.pwvRaw === null || sample.pwvCorrected === null) return
    if (sample.flags.includes('high_opacity')) return
    const index = nearestIndex(reference.times, sample.time, reference.maxGapMs)
    if (index < 0) return
    before.push(sample.pwvRaw)
    after.push(sample.pwvCorrected)
    truth.push(reference.values[index])
    days.add(Math.floor(reference.times[index] / DAY_MS))
  })
  const qualityBefore = quality(before, truth)
  const qualityAfter = quality(after, truth)
  return {
    pairs: truth.length,
    days: days.size,
    before: qualityBefore,
    after: qualityAfter,
    verdict: comparisonVerdict(qualityBefore.medianAbsDifference, qualityAfter.medianAbsDifference, days.size),
  }
}

export const buildComparison = (
  samplesByChannel: ReadonlyMap<CorrectionChannel, readonly ChannelSample[]>,
  references: readonly ReferenceSeries[],
): ComparisonRow[] => Array.from(samplesByChannel.entries()).flatMap(([channel, samples]) => (
  references.map((reference) => ({ channel, reference, ...compareWithReference(samples, reference) }))
))

export type ChannelState = {
  total: number
  corrected: number
  /** Points with a raw Tk that could not be corrected: too few reference days */
  noReference: number
  /** Doubts about points that were corrected */
  highOpacity: number
  opacityUndefined: number
  unphysical: number
}

export const channelState = (samples: readonly ChannelSample[]): ChannelState => {
  const corrected = samples.filter((sample) => sample.tbCorrected !== null)
  const flagged = (list: readonly ChannelSample[], flag: CorrectionFlag) => (
    list.filter((sample) => sample.flags.includes(flag)).length
  )
  return {
    total: samples.length,
    corrected: corrected.length,
    noReference: flagged(samples.filter((sample) => sample.tbCorrected === null && sample.tbRaw !== null), 'no_reference'),
    highOpacity: flagged(corrected, 'high_opacity'),
    opacityUndefined: flagged(corrected, 'opacity_undefined'),
    unphysical: flagged(corrected, 'unphysical'),
  }
}

/** A day whose calibration was refined, so its reference is known. */
export type RefinedDay = CorrectionDay & { slope: number; intercept: number; reference: CorrectionReference }

export const refinedDays = (days: readonly CorrectionDay[]): RefinedDay[] => days.filter((day): day is RefinedDay => (
  isFiniteNumber(day.slope) && isFiniteNumber(day.intercept) && day.reference !== null
))

/** Days that start to follow another kind of reference; the correction can jump there. */
export const referenceChanges = (days: readonly RefinedDay[]): RefinedDay[] => (
  days.filter((day, index) => index > 0 && day.reference !== days[index - 1].reference)
)
