<template>
  <section id="windows" class="windows">
    <div class="intro">
      <h2>{{ t.title }}</h2>
      <p>{{ t.text }}</p>
    </div>

    <figure>
      <div ref="plot" class="plot" @pointermove="onMove" @pointerleave="cursor = null">
        <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="summary">
          <defs>
            <clipPath id="open-sky"><path :d="areaPath" /></clipPath>
            <linearGradient id="deep-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#0a1322" />
              <stop offset="1" stop-color="#2b4a7a" />
            </linearGradient>
          </defs>
          <rect class="fog" :width="W" :height="H" />
          <g clip-path="url(#open-sky)">
            <rect :width="W" :height="H" fill="url(#deep-sky)" />
            <circle v-for="(star, i) in stars" :key="i" :cx="star.x" :cy="star.y" :r="star.r" fill="#fff" :opacity="star.o" />
          </g>
          <path class="edge" :d="linePath" vector-effect="non-scaling-stroke" />
          <line v-if="cursor !== null" class="cursor" :x1="xOf(cursor)" :x2="xOf(cursor)" y1="0" :y2="H" vector-effect="non-scaling-stroke" />
        </svg>
        <span v-for="line in LINES" :key="line.f" class="line-label" :style="{ left: percentX(line.f) }">{{ line.name }}<small>{{ num(line.f) }} {{ t.ghz }}</small></span>
        <output v-if="cursor !== null" class="tip" :class="{ flip: cursor > 150 }" :style="{ left: percentX(cursor) }">
          <b>{{ Math.round(transmission(cursor, pwv) * 100) }}%</b> {{ t.passes }}
          <small>{{ cursor.toFixed(0) }} {{ t.ghz }}, {{ num(299.79 / cursor, 2) }} {{ t.mm }}</small>
        </output>
      </div>

      <div class="bands">
        <div v-for="band in bands" :key="band.key" class="band" :class="`b${band.key}`" :style="{ left: percentX(band.range[0]), width: `calc(${percentX(band.range[1])} - ${percentX(band.range[0])})` }">
          <span class="band-name">{{ t.channel[band.key] }}</span>
          <span class="band-range">{{ band.range[0] }}–{{ band.range[1] }} {{ t.ghz }}</span>
        </div>
      </div>

      <div class="controls">
        <div class="slider">
          <label for="windows-pwv">{{ t.water }} <b>{{ num(pwv, 1) }} {{ t.mm }}</b></label>
          <SitePwvSlider id="windows-pwv" v-model="pwv" />
        </div>
        <div class="layer">
          <div class="layer-box" aria-hidden="true"><i :style="{ height: `${pwv}mm` }" /></div>
          <p>{{ t.layer }}</p>
        </div>
        <dl>
          <div v-for="band in bands" :key="band.key" :class="`b${band.key}`">
            <dt>{{ t.skyAt[band.key] }}</dt>
            <dd>{{ Math.round(skyTemperature(band.key, pwv)) }} <small>{{ t.kelvin }}</small></dd>
          </div>
        </dl>
      </div>
      <figcaption>{{ t.caption }}</figcaption>
    </figure>
  </section>
</template>

<script setup lang="ts">
import { BANDS, bandTransmission, skyTemperature, transmission, type Band } from '~/utils/atmosphereModel'

const pwv = useSitePwv()
const { num } = useLocale()
const t = useText({
  ru: {
    title: 'Атмосфера открывает космос только через окна',
    text: 'Кислород и водяной пар поглощают миллиметровое излучение. Между их линиями остаются окна прозрачности, в них и работают радиотелескопы. Кислорода в воздухе всегда поровну, а количество воды за сутки меняется в несколько раз, и вместе с ней окна то открыты, то затянуты.',
    ghz: 'ГГц',
    mm: 'мм',
    kelvin: 'К',
    passes: 'проходит',
    channel: { '2mm': 'Канал 2 мм', '3mm': 'Канал 3 мм' },
    skyAt: { '2mm': 'Небо на 2 мм', '3mm': 'Небо на 3 мм' },
    water: 'Осаждённая вода',
    layer: 'Слой в натуральную величину: столько воды получится, если осадить весь пар над головой.',
    caption: 'Упрощённая модель пропускания в зените для площадки на высоте около 2,5 км.',
    summary: (three: number, two: number) => `Пропускание атмосферы от 60 до 190 ГГц: ${three}% в канале 3 мм и ${two}% в канале 2 мм`,
  },
  en: {
    title: 'The atmosphere shows us space only through windows',
    text: 'Oxygen and water vapour absorb millimetre waves. Between their lines are transparent windows, and that is where radio telescopes work. The share of oxygen in the air never changes. The amount of water changes several times over within a day, and the windows clear or cloud over with it.',
    ghz: 'GHz',
    mm: 'mm',
    kelvin: 'K',
    passes: 'gets through',
    channel: { '2mm': '2 mm channel', '3mm': '3 mm channel' },
    skyAt: { '2mm': 'Sky at 2 mm', '3mm': 'Sky at 3 mm' },
    water: 'Precipitable water',
    layer: 'The layer is life-size: this much water would remain if all the vapour overhead fell as rain.',
    caption: 'A simplified model of zenith transmission for a site at about 2.5 km.',
    summary: (three: number, two: number) => `Atmospheric transmission from 60 to 190 GHz: ${three}% in the 3 mm channel and ${two}% in the 2 mm channel`,
  },
})

const W = 1000
const H = 420
const F_MIN = 60
const F_MAX = 190
const LINES = [
  { name: 'O₂', f: 118.75 },
  { name: 'H₂O', f: 183.31 },
]

const bands = (Object.keys(BANDS) as Band[]).reverse().map((key) => ({ key, ...BANDS[key] }))
const xOf = (f: number) => ((f - F_MIN) / (F_MAX - F_MIN)) * W
const percentX = (f: number) => `${xOf(f) / (W / 100)}%`

const frequencies = Array.from({ length: 521 }, (_, i) => F_MIN + ((F_MAX - F_MIN) * i) / 520)
const linePath = computed(() =>
  frequencies.map((f, i) => `${i ? 'L' : 'M'}${xOf(f).toFixed(1)} ${(H - transmission(f, pwv.value) * (H - 26)).toFixed(1)}`).join(''),
)
const areaPath = computed(() => `${linePath.value}L${W} ${H}L0 ${H}Z`)

const stars = Array.from({ length: 150 }, (_, i) => {
  const hash = (n: number) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v) }
  return { x: +(hash(i) * W).toFixed(1), y: +(hash(i + 500) * H).toFixed(1), r: +(0.5 + hash(i + 900) ** 5 * 1.6).toFixed(2), o: +(0.35 + hash(i + 1300) * 0.6).toFixed(2) }
})

const plot = ref<HTMLElement | null>(null)
const cursor = ref<number | null>(null)
const onMove = (event: PointerEvent) => {
  const box = plot.value!.getBoundingClientRect()
  const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
  cursor.value = F_MIN + share * (F_MAX - F_MIN)
}

const summary = computed(() =>
  t.value.summary(Math.round(bandTransmission('3mm', pwv.value) * 100), Math.round(bandTransmission('2mm', pwv.value) * 100)))
</script>

<style scoped>
.windows { padding: clamp(80px, 11vw, 150px) var(--gutter) clamp(70px, 9vw, 120px); }
.intro { display: grid; grid-template-columns: 1.15fr 1fr; gap: 24px 64px; align-items: end; max-width: 1240px; margin: 0 auto clamp(32px, 4vw, 56px); }
.intro p { margin: 0; }
figure { max-width: 1240px; margin: 0 auto; }
.plot { position: relative; height: clamp(260px, 36vw, 440px); border-radius: 20px 20px 0 0; overflow: hidden; touch-action: pan-y; }
.plot svg { display: block; width: 100%; height: 100%; }
.fog { fill: var(--surface-3); }
.edge { fill: none; stroke: var(--text-strong); stroke-width: 1.5; }
:global([data-theme='dark'] .windows .fog) { fill: #6d8199; }
.cursor { stroke: var(--glow); stroke-width: 1.5; }
.line-label { position: absolute; top: 14px; transform: translateX(-50%); display: grid; text-align: center; font-size: 15px; font-weight: 600; color: #0f1f33; pointer-events: none; }
.line-label small { font-size: 12px; font-weight: 400; }
.tip { position: absolute; bottom: 18px; margin-left: 12px; padding: 9px 13px; border-radius: 10px; background: #fff; color: #22334a; font-size: 14px; white-space: nowrap; pointer-events: none; box-shadow: var(--shadow-soft); }
.tip.flip { transform: translateX(calc(-100% - 24px)); }
.tip b { font-size: 17px; }
.tip small { display: block; color: #56687c; }

.bands { position: relative; height: 62px; }
.band { position: absolute; top: 0; display: flex; justify-content: space-between; gap: 8px; padding-top: 9px; border-top: 5px solid var(--band); font-size: 14px; }
.b2mm { --band: var(--band-2mm); }
.b3mm { --band: var(--band-3mm); }
.band-name { color: var(--band); font-weight: 600; }
.band-range { color: var(--muted); }

.controls { display: grid; grid-template-columns: 1.3fr 1.2fr auto; gap: 28px 56px; align-items: center; margin-top: 18px; }
.slider label { font-size: 15px; }
.slider b { color: var(--text-strong); font-variant-numeric: tabular-nums; }
.layer { display: flex; align-items: center; gap: 18px; }
.layer-box { flex: none; position: relative; width: 74px; height: 30mm; border: 1.5px solid var(--border-strong); border-top: 0; border-radius: 0 0 8px 8px; overflow: hidden; }
.layer-box i { position: absolute; inset: auto 0 0; background: linear-gradient(var(--band-2mm), color-mix(in srgb, var(--band-2mm) 65%, #0e1828)); }
.layer p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted); }
dl { display: flex; gap: 32px; margin: 0; }
dt { font-size: 14px; color: var(--muted); white-space: nowrap; }
dd { min-width: 3.2em; margin: 2px 0 0; font-size: 32px; font-weight: 600; letter-spacing: -0.02em; color: var(--band); font-variant-numeric: tabular-nums; }
dd small { font-size: 17px; }
figcaption { margin-top: 26px; font-size: 13px; color: var(--muted); }

@media (max-width: 960px) {
  .intro { grid-template-columns: 1fr; }
  .controls { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .band { flex-direction: column; gap: 0; }
  .line-label small { display: none; }
}
</style>
