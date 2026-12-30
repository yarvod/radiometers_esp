import { currentFormat } from '~/composables/useLocale'

/**
 * Look of all cabinet charts. A dataset says what it shows (`tone`), and the colour is
 * chosen when the chart is painted, so a theme change repaints without rebuilding data.
 */
export type ChartTone =
  | 'channel1'
  | 'band2mm'
  | 'band3mm'
  /** The measured value others are compared with. */
  | 'reference'
  | 'zero'
  | 'teal'
  | 'violet'
  | 'magenta'
  | 'olive'
  | 'grey'

export type ToneStyle = { tone: ChartTone; borderDash?: number[] }

/** Colours of the two receiver channels in CSS, for swatches next to the charts. */
export const BAND_CSS_COLORS = { 2: 'var(--band-2mm)', 3: 'var(--band-3mm)' } as const

const TOKENS: Partial<Record<ChartTone, string>> = {
  band2mm: '--band-2mm',
  band3mm: '--band-3mm',
  reference: '--chart-strong',
  zero: '--chart-text',
  grey: '--chart-text',
}
// Any two of these and the band colours differ for protan and deutan vision too.
const SERIES = {
  light: { teal: '#14a085', violet: '#ad68ea', magenta: '#95105f', olive: '#465212' },
  dark: { teal: '#7ff0cb', violet: '#8468ea', magenta: '#dc3f86', olive: '#86a828' },
}

const readToken = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

const toneColor = (tone: ChartTone) => {
  const token = TOKENS[tone]
  if (token) return readToken(token)
  const series = document.documentElement.dataset.theme === 'dark' ? SERIES.dark : SERIES.light
  return series[tone === 'channel1' ? 'teal' : tone as keyof typeof series]
}

const withAlpha = (hex: string, alpha: number) => (
  /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : hex
)

// After the last colour the same ones repeat with another dash.
const cycle = (tones: ChartTone[], dashes: Array<number[] | undefined>) => (index: number): ToneStyle => {
  const borderDash = dashes[Math.floor(index / tones.length) % dashes.length]
  return { tone: tones[index % tones.length], ...(borderDash ? { borderDash } : {}) }
}
export const seriesStyle = cycle(['teal', 'violet', 'magenta', 'olive', 'grey'], [undefined, [7, 4], [2, 3]])
export const gnssStyle = cycle(['violet', 'olive', 'grey'], [undefined, [2, 3]])
export const soundingStyle = cycle(['magenta', 'teal', 'grey'], [[6, 4], [2, 3]])

/** `faded` is for a line behind the main one, `filled` for an area under the line. */
export const paintDatasets = (datasets: Array<Record<string, any>>) => {
  datasets.forEach((dataset) => {
    if (!dataset.tone) return
    const color = toneColor(dataset.tone)
    dataset.borderColor = dataset.faded ? withAlpha(color, 0.55) : color
    dataset.backgroundColor = dataset.filled ? withAlpha(color, 0.14) : dataset.borderColor
    dataset.pointBackgroundColor = dataset.borderColor
  })
  return datasets
}

// Date above time: a one-line label is too wide for a half-width chart.
function twoLineTick(this: any, value: number | string) { return String(this.getLabelForValue(value)).split(', ') }

/** Options with the colours of the current theme and the number format of the current language; build them again to repaint. */
export const lineChartOptions = (yScales: Record<string, any>, extra: { x?: Record<string, any>; tooltip?: Record<string, any> } = {}) => {
  const text = readToken('--chart-text')
  const strong = readToken('--chart-strong')
  const grid = readToken('--chart-grid')
  const scale = (options: Record<string, any>) => ({
    ...options,
    ticks: { maxTicksLimit: 6, ...options.ticks, color: text },
    grid: { ...options.grid, color: grid, drawTicks: false },
    border: { color: grid },
    ...(options.title ? { title: { ...options.title, color: text } } : {}),
  })
  const x = {
    ...extra.x,
    ticks: { autoSkip: true, autoSkipPadding: 40, maxRotation: 0, minRotation: 0, padding: 6, callback: twoLineTick, ...extra.x?.ticks },
    grid: { display: false },
  }
  return {
    locale: currentFormat(),
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    normalized: true,
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 4, right: 8, bottom: 4, left: 4 } },
    plugins: {
      legend: {
        position: 'top',
        align: 'start',
        // A flat box draws the line itself, with its dash.
        labels: { boxWidth: 20, boxHeight: 0, padding: 12, color: text },
      },
      tooltip: {
        backgroundColor: readToken('--surface'),
        borderColor: readToken('--border-strong'),
        borderWidth: 1,
        titleColor: strong,
        bodyColor: readToken('--text'),
        padding: 10,
        cornerRadius: 8,
        boxWidth: 10,
        boxHeight: 10,
        boxPadding: 5,
        ...extra.tooltip,
      },
    },
    scales: Object.fromEntries(Object.entries({ x, ...yScales }).map(([id, options]) => [id, scale(options)])),
  }
}

/** Repaints in place: data, zoom and hidden series stay. */
export const repaintChart = (chart: any, options: Record<string, any>) => {
  chart.options = options
  paintDatasets(chart.data.datasets)
  chart.update('none')
}

export const loadChartCtor = async () => {
  const module: any = await import('chart.js/auto')
  const ChartCtor = module?.Chart || module?.default || module
  ChartCtor.defaults.font.family = readToken('--font')
  return ChartCtor
}
