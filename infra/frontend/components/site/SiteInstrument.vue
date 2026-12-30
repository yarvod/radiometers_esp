<template>
  <section id="instrument" ref="root" class="instrument" :class="{ ready: state === 'ready' }">
    <div class="stage">
      <div class="view">
        <canvas v-if="state !== 'failed'" ref="canvas" role="img" :aria-label="t.model" />
        <img v-else src="/site/wmk23-interior.webp" width="1470" height="1106" :alt="t.drawing">
        <p v-if="state === 'loading'" class="loading">{{ t.loading }}</p>
        <div v-if="state === 'ready'" class="labels" aria-hidden="true">
          <svg><g v-for="key in LABELS" :key="key" :class="{ on: STEP_LABELS[step].includes(key) }"><line :ref="(element) => { leaders[key] = element as SVGLineElement | null }" /><circle :ref="(element) => { dots[key] = element as SVGCircleElement | null }" r="3.5" /></g></svg>
          <b v-for="key in LABELS" :key="key" :ref="(element) => { names[key] = element as HTMLElement | null }" :class="{ on: STEP_LABELS[step].includes(key) }">{{ t.labels[key] }}</b>
        </div>
      </div>
      <ol class="dots" aria-hidden="true"><li v-for="i in 4" :key="i" :class="{ on: step === i - 1 }" /></ol>
    </div>

    <div class="steps">
      <article v-for="(item, i) in t.steps" :key="i">
        <div class="step-text">
          <component :is="i ? 'h3' : 'h2'">{{ item.title }}</component>
          <p>{{ item.text }}</p>
          <div v-if="i === 2" class="trace">
            <div class="trace-head">
              <span class="state" :class="phase">{{ t.phase[phase] }}</span>
              <span class="timer">{{ secondsLeft }} {{ t.second }}</span>
            </div>
            <svg viewBox="0 0 560 150" preserveAspectRatio="none" aria-hidden="true">
              <path v-for="band in BAND_KEYS" :key="band" class="signal" :class="`b${band}`" :ref="(element) => { traces[band] = element as SVGPathElement | null }" vector-effect="non-scaling-stroke" />
            </svg>
            <div class="trace-foot">
              <span v-for="band in BAND_KEYS" :key="band" :class="`b${band}`">{{ t.reading[band](Math.round(skyTemperature(band, pwv))) }}</span>
            </div>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { skyTemperature, type Band } from '~/utils/atmosphereModel'
import type { InstrumentLabel, InstrumentScene, MirrorPhase } from '~/utils/instrumentScene'

const t = useText({
  ru: {
    model: 'Трёхмерная модель WMK-23: корпус, ребристая крышка, окно, поворотное зеркало, приёмники и платы',
    drawing: 'Чертёж WMK-23 со снятой крышкой: поворотное зеркало, рупоры, платы и разъёмы',
    loading: 'Загружаем модель…',
    second: 'с',
    phase: { sky: 'Смотрит в зенит', load: 'Смотрит на эталон' },
    reading: { '3mm': (k: number) => `${k} К небо на 3 мм`, '2mm': (k: number) => `${k} К небо на 2 мм` },
    labels: {
      cooler: 'радиатор',
      window: 'окно',
      mirror: 'зеркало',
      receivers: 'приёмники 2 и\u00a03\u00a0мм',
      load: 'эталон',
      adc: 'плата АЦП',
      mainboard: 'главная плата',
      body: 'корпус',
    },
    steps: [
      {
        title: 'Загляните внутрь WMK-23',
        text: 'Герметичная коробка 262 × 238 × 123 мм весит два килограмма и работает на крыше без людей. Модель построена по рабочим чертежам прибора. Покрутите её и листайте дальше.',
      },
      {
        title: 'Крышка, оптика, электроника',
        text: 'Рёбра на крышке отводят тепло. Окно из фторопласта пропускает 98% излучения, а воду и пыль внутрь не пускает. Под ним зеркало и приёмники, ещё ниже платы.',
      },
      {
        title: 'Небо, эталон, небо, эталон',
        text: 'Пять секунд зеркало направляет на антенны излучение из зенита, ещё пять показывает им чёрное тело с известной температурой. По второму измерению видно, не ушла ли шкала первого.',
      },
      {
        title: 'Сигнал становится числом',
        text: 'Сигнал приёмников оцифровывают 24-разрядные АЦП. Главная плата держит температуру внутри с точностью ±0,2 °C, берёт время и координаты у ГНСС и отправляет данные по Ethernet или Wi-Fi.',
      },
    ],
  },
  en: {
    model: 'Three-dimensional model of WMK-23: housing, ribbed lid, window, rotating mirror, receivers and boards',
    drawing: 'Drawing of WMK-23 without its lid: rotating mirror, horns, boards and connectors',
    loading: 'Loading the model…',
    second: 's',
    phase: { sky: 'Looking at the zenith', load: 'Looking at the load' },
    reading: { '3mm': (k: number) => `${k} K sky at 3 mm`, '2mm': (k: number) => `${k} K sky at 2 mm` },
    labels: {
      cooler: 'heat sink',
      window: 'window',
      mirror: 'mirror',
      receivers: '2 and 3\u00a0mm receivers',
      load: 'load',
      adc: 'ADC board',
      mainboard: 'main board',
      body: 'housing',
    },
    steps: [
      {
        title: 'Look inside WMK-23',
        text: 'A sealed box of 262 × 238 × 123 mm weighs two kilograms and works on a rooftop with nobody around. The model is built from the working drawings of the instrument. Turn it, then keep scrolling.',
      },
      {
        title: 'Lid, optics, electronics',
        text: 'The ribs on the lid carry heat away. The PTFE window passes 98% of the radiation and keeps water and dust out. The mirror and the receivers sit under it, the boards below them.',
      },
      {
        title: 'Sky, load, sky, load',
        text: 'For five seconds the mirror sends radiation from the zenith to the antennas, for the next five it shows them a blackbody of known temperature. The second reading tells whether the scale of the first has drifted.',
      },
      {
        title: 'The signal becomes a number',
        text: 'The receiver signal is digitised by 24-bit ADCs. The main board keeps the inside stable to ±0.2 °C, takes time and position from GNSS and sends the data over Ethernet or Wi-Fi.',
      },
    ],
  },
})

const LABELS: InstrumentLabel[] = ['cooler', 'window', 'receivers', 'mirror', 'load', 'adc', 'mainboard', 'body']
const STEP_LABELS: InstrumentLabel[][] = [
  [],
  ['cooler', 'window', 'mirror', 'receivers', 'adc', 'mainboard', 'body'],
  ['window', 'mirror', 'receivers', 'load'],
  ['adc', 'mainboard'],
]
const BAND_KEYS: Band[] = ['3mm', '2mm']

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const visible = useOnScreen(root)
const { theme } = useTheme()
const pwv = useSitePwv()

// --- Scene -----------------------------------------------------------------------
const state = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')
const step = ref(0)
const names = {} as Record<InstrumentLabel, HTMLElement | null>
const leaders = {} as Record<InstrumentLabel, SVGLineElement | null>
const dots = {} as Record<InstrumentLabel, SVGCircleElement | null>
/** Height of every name on the screen; it follows its part softly. */
const nameY = {} as Record<InstrumentLabel, number | undefined>
let scene: InstrumentScene | null = null
let gone = false
let viewWidth = 0

const isNarrow = (width: number) => width <= 760
const labelColumn = (width: number) => (isNarrow(width) ? 106 : 204)

/** Where the model stands: beside the text on a wide screen, above its card on a phone. Names get a column on the right. */
const framesOf = (width: number, height: number) => {
  viewWidth = width
  const texts = [...(root.value?.querySelectorAll<HTMLElement>('.step-text') ?? [])]
  return STEP_LABELS.map((labels, index) => {
    const right = labels.length ? labelColumn(width) : isNarrow(width) ? 10 : 24
    return isNarrow(width)
      ? { left: 26, right, top: 72, bottom: (texts[index]?.offsetHeight ?? height * 0.35) + 40 }
      : { left: width * 0.38 + 34, right, top: 84, bottom: 36 }
  })
}

/** The names keep their order, so they never swap places while the model turns. */
const placeLabels = (points: Record<InstrumentLabel, { x: number; y: number }>, dt: number) => {
  const width = viewWidth
  const column = width - labelColumn(width) + 14
  const gap = 40 // two lines on a phone
  const follow = dt ? 1 - Math.exp(-dt * 12) : 1
  let floor = -Infinity
  for (const key of LABELS) {
    if (!STEP_LABELS[step.value].includes(key)) { nameY[key] = undefined; continue }
    const { x, y } = points[key]
    const wanted = Math.max(y, floor + gap)
    floor = wanted
    const shown = (nameY[key] ??= wanted) + (wanted - nameY[key]!) * follow
    nameY[key] = shown
    names[key]?.style.setProperty('transform', `translate(${column}px, ${shown.toFixed(1)}px) translateY(-50%)`)
    dots[key]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
    const line = leaders[key]
    if (!line) continue
    line.setAttribute('x1', x.toFixed(1))
    line.setAttribute('y1', y.toFixed(1))
    line.setAttribute('x2', String(column))
    line.setAttribute('y2', shown.toFixed(1))
  }
}

const load = async () => {
  if (state.value !== 'idle') return
  state.value = 'loading'
  try {
    const { createInstrumentScene } = await import('~/utils/instrumentScene')
    const created = await createInstrumentScene({
      canvas: canvas.value!,
      modelUrl: '/site/wmk23.glb',
      still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      frames: framesOf,
      onLabels: placeLabels,
    })
    if (gone) return created.destroy()
    scene = created
    scene.setNight(document.documentElement.dataset.theme === 'dark')
    scene.setPhase(phase.value)
    state.value = 'ready'
    await nextTick()
    onScroll()
    scene.jump()
    scene.setRunning(visible.value)
  } catch (error) {
    // No WebGL or no network: the drawing tells the same story.
    console.warn('3D model is not available', error)
    state.value = 'failed'
  }
}

/** The picture rests while a text is being read and changes on the way to the next one. */
const onScroll = () => {
  const box = root.value!.getBoundingClientRect()
  const stepHeight = box.height / t.value.steps.length
  const raw = Math.min(3, Math.max(0, -box.top / stepHeight))
  const from = Math.floor(raw)
  const share = Math.min(1, Math.max(0, (raw - from - 0.15) / 0.7))
  step.value = Math.round(raw)
  scene?.setStage(from + share)
}

let observer: IntersectionObserver | undefined
onMounted(() => {
  // The library and the model are fetched one screen ahead.
  observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return
    observer?.disconnect()
    void load()
  }, { rootMargin: '100% 0px' })
  observer.observe(root.value!)
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => {
  gone = true
  observer?.disconnect()
  window.removeEventListener('scroll', onScroll)
  scene?.destroy()
})
watch(theme, (value) => scene?.setNight(value === 'dark'))

// --- Measuring cycle -------------------------------------------------------------
const LOAD_K = 303
const HALF_S = 5
const TRACE_S = 30
const time = ref(1.2)
const phase = computed<MirrorPhase>(() => (time.value % (2 * HALF_S) < HALF_S ? 'sky' : 'load'))
const secondsLeft = computed(() => Math.ceil(HALF_S - (time.value % HALF_S)))
watch(phase, (value) => scene?.setPhase(value))

const traces = {} as Record<Band, SVGPathElement | null>
const TRACE_POINTS = 280
/** Last 30 seconds of the detector signal, newest on the right. Points stand on a fixed time grid, so the curve glides. */
const tracePath = (band: Band) => {
  const sky = skyTemperature(band, pwv.value)
  const pitch = TRACE_S / TRACE_POINTS
  const first = Math.floor((time.value - TRACE_S) / pitch)
  let path = ''
  for (let i = first; i <= first + TRACE_POINTS + 1; i++) {
    const at = i * pitch
    const inCycle = ((at % (2 * HALF_S)) + 2 * HALF_S) % (2 * HALF_S)
    const noise = Math.sin(i * 12.9898 + (band === '2mm' ? 1 : 7)) * 1.3
    const kelvin = (inCycle < HALF_S ? sky : LOAD_K) + noise
    path += `${path ? 'L' : 'M'}${(((at - time.value + TRACE_S) / TRACE_S) * 560).toFixed(1)} ${(142 - (kelvin / 320) * 134).toFixed(1)}`
  }
  return path
}
// Written past the template: re-rendering the whole section on every frame would make the model stutter.
const drawTraces = () => { for (const band of BAND_KEYS) traces[band]?.setAttribute('d', tracePath(band)) }
onMounted(drawTraces)
watch(pwv, drawTraces)

let frame = 0
let last = 0
const tick = (now: number) => {
  if (step.value === 2) {
    time.value += Math.min((now - last) / 1000, 0.1)
    drawTraces()
  }
  last = now
  frame = requestAnimationFrame(tick)
}
watch(visible, (value) => {
  scene?.setRunning(value)
  cancelAnimationFrame(frame)
  if (!value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  last = performance.now()
  frame = requestAnimationFrame(tick)
})
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<style scoped>
.instrument { position: relative; background: linear-gradient(var(--bg), var(--surface-3) 12%, var(--surface-3) 88%, var(--surface)); }
.stage { position: sticky; top: 0; height: 100vh; height: 100svh; overflow: hidden; }
.view { position: absolute; inset: 0; }
canvas { display: block; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; cursor: grab; touch-action: pan-y; }
canvas:active { cursor: grabbing; }
.ready canvas { opacity: 1; }
.view img { position: absolute; inset: 60px 0 0 38%; width: 62%; height: calc(100% - 60px); object-fit: contain; padding: 6%; }
:global([data-theme='dark'] .instrument .view img) { filter: invert(1) hue-rotate(180deg); opacity: 0.86; }
.loading { position: absolute; inset: 50% 0 auto 38%; margin: 0; text-align: center; color: var(--muted); font-size: 15px; pointer-events: none; }

.labels { position: absolute; inset: 0; pointer-events: none; }
.labels svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.labels g, .labels b { opacity: 0; transition: opacity 0.35s ease; }
.labels .on { opacity: 1; transition-delay: 0.2s; }
.labels line { stroke: color-mix(in srgb, var(--glow-strong) 70%, var(--text)); stroke-width: 1; }
.labels circle { fill: var(--glow-strong); stroke: var(--surface); stroke-width: 1.5; }
.labels b {
  position: absolute;
  left: 0;
  top: 0;
  width: max-content;
  max-width: 184px;
  padding: 5px 11px;
  border-radius: 9px;
  background: var(--surface);
  box-shadow: 0 0 0 1px var(--border);
  color: var(--text-strong);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.2;
}

.dots { position: absolute; left: calc(38% + 14px); top: 50%; display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; transform: translateY(-50%); }
.dots li { width: 7px; height: 7px; border-radius: 4px; background: var(--border-strong); transition: height 0.4s ease, background 0.4s ease; }
.dots li.on { height: 26px; background: var(--glow-strong); }

/* The texts scroll over the fixed picture, but clicks and drags pass through to it. */
.steps { position: relative; margin-top: -100vh; margin-top: -100svh; pointer-events: none; }
article { display: flex; align-items: center; min-height: 100vh; min-height: 100svh; padding: 80px 0 40px var(--gutter); }
.step-text { width: min(420px, 33vw); pointer-events: auto; }
h3 { margin: 0; font-size: clamp(26px, 2.8vw, 40px); line-height: 1.12; letter-spacing: -0.03em; font-weight: 600; color: var(--text-strong); text-wrap: balance; }
.step-text p { margin: 18px 0 0; }

.b2mm { --band: var(--band-2mm); }
.b3mm { --band: var(--band-3mm); }
.trace { margin-top: 26px; }
.trace-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.state { font-size: 19px; font-weight: 600; letter-spacing: -0.02em; color: var(--accent); }
.state.load { color: var(--band-3mm); }
.timer { color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.trace svg { display: block; width: 100%; height: 112px; margin: 10px 0; border-bottom: 1px solid var(--border-strong); }
.signal { fill: none; stroke: var(--band); stroke-width: 2; stroke-linejoin: round; }
.trace-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 16px; font-size: 14px; font-variant-numeric: tabular-nums; }
.trace-foot span { color: var(--band); }

@media (max-width: 760px) {
  .view img { inset: 60px 0 auto; width: 100%; height: 52%; }
  .loading { inset: 32% 0 auto; }
  .dots { left: 10px; top: 34%; }
  .labels b { max-width: 88px; padding: 3px 8px; border-radius: 7px; font-size: 12px; }
  article { align-items: flex-end; padding: 0 12px 16px; }
  .step-text { width: 100%; padding: 18px 20px 20px; border-radius: var(--radius-lg); background: color-mix(in srgb, var(--surface) 92%, transparent); backdrop-filter: blur(10px); box-shadow: var(--shadow); }
  h2 { font-size: 27px; }
  h3 { font-size: 23px; }
  .step-text p { margin-top: 10px; font-size: 15px; line-height: 1.5; }
  .trace { margin-top: 12px; }
  .state { font-size: 16px; }
  .trace svg { height: 70px; margin: 6px 0; }
  .trace-foot { font-size: 13px; }
}
</style>
