<template>
  <section id="cabinet" ref="root" class="cabinet">
    <div class="wrap">
      <div class="text">
        <h2>{{ t.title }}</h2>
        <p>{{ t.text }}</p>
        <p>{{ t.demoText }}</p>
        <div class="actions">
          <NuxtLink to="/demo" class="cta">{{ t.demo }}</NuxtLink>
          <NuxtLink :to="token ? '/devices' : '/login'" class="link">{{ token ? t.open : t.signIn }}</NuxtLink>
        </div>
      </div>

      <div class="panel" role="group" :aria-label="t.panel">
        <div class="panel-head">
          <span class="dot" :class="{ off: restarting }" />
          <b>{{ t.device }}</b>
          <span class="muted" aria-live="polite">{{ status }}</span>
          <span class="reading">{{ num(shownWater, 1) }} <small>{{ t.mm }}</small></span>
        </div>

        <div class="panel-body">
          <figure>
            <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
              <line v-for="y in [44, 88, 132, 176]" :key="y" x1="0" :x2="W" :y1="y" :y2="y" class="grid" vector-effect="non-scaling-stroke" />
              <rect v-for="(span, i) in loadSpans" :key="i" class="on-load" :x="span.x" :width="span.width" y="0" :height="H" />
              <path v-for="channel in CHANNELS" :key="channel.band" :class="`b${channel.band}`" :d="path(channel.shift)" vector-effect="non-scaling-stroke" />
            </svg>
            <figcaption>
              <span v-for="channel in CHANNELS" :key="channel.band" :class="`b${channel.band}`">{{ t.by[channel.band] }}</span>
            </figcaption>
          </figure>

          <div class="optics" :class="{ load: onLoad, off: restarting }">
            <svg viewBox="0 0 140 140" aria-hidden="true">
              <path class="ray sky-ray" d="M92 2V70H46" />
              <path class="ray load-ray" d="M92 116V70H46" />
              <path class="horn" d="M20 63h12l14-10v34L32 77H20Z" />
              <path class="absorber" d="M62 138v-9l5-12 5 12 5-12 5 12 5-12 5 12 5-12 5 12 5-12 5 12 5-12 5 12v9Z" />
              <rect class="plate" x="66" y="67" width="52" height="6" rx="3" />
            </svg>
            <dl>
              <div v-for="channel in CHANNELS" :key="channel.band" :class="`b${channel.band}`">
                <dt>{{ t.channel[channel.band] }}</dt><dd>{{ restarting ? '—' : `${Math.round(kelvins[channel.band])} ${t.kelvin}` }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="commands">
          <button type="button" :disabled="restarting" @click="turnMirror">{{ onLoad ? t.toSky : t.toLoad }}</button>
          <button type="button" :class="{ on: logging }" :disabled="restarting" @click="logging = !logging">{{ logging ? t.stop : t.start }}</button>
          <button type="button" :disabled="restarting" @click="restart">{{ t.restart }}</button>
          <span class="muted rows">{{ t.rows(rows) }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { skyTemperature, type Band } from '~/utils/atmosphereModel'

const token = useCookie('access_token')
const { num } = useLocale()
const t = useText({
  ru: {
    title: 'Прибор в горах, управление в браузере',
    text: 'В кабинете видны сигнал, температуры и водяной пар прямо сейчас и за любой период, рядом спутники ГНСС, погода и аэрологические зонды. Отсюда же включают запись, поворачивают зеркало и меняют температуру термостата. Доступ вы получаете вместе с прибором.',
    demoText: 'В демо всё это можно трогать: приборы там вымышленные, а кнопки настоящие.',
    demo: 'Попробовать кабинет',
    open: 'Перейти в кабинет',
    signIn: 'Войти в кабинет',
    device: 'Демо-прибор',
    panel: 'Пульт вымышленного прибора',
    atSky: 'смотрит в зенит',
    atLoad: 'смотрит на эталон',
    restarting: 'перезапускается',
    mm: 'мм',
    kelvin: 'К',
    channel: { '2mm': '2 мм', '3mm': '3 мм' },
    by: { '2mm': 'вода по каналу 2 мм', '3mm': 'по каналу 3 мм' },
    start: 'Начать запись',
    stop: 'Остановить запись',
    toLoad: 'Повернуть зеркало на эталон',
    toSky: 'Вернуть зеркало в зенит',
    restart: 'Перезапустить',
    rows: (n: number) => `Записано строк: ${n}`,
  },
  en: {
    title: 'The instrument is in the mountains, the controls are in your browser',
    text: 'The dashboard shows the signal, temperatures and water vapour right now and over any period, along with GNSS satellites, weather and radiosondes. From here you also start a recording, turn the mirror and change the thermostat temperature. Access comes with the instrument.',
    demoText: 'In the demo you can touch all of it: the instruments are made up, but the buttons work.',
    demo: 'Try the dashboard',
    open: 'Go to the dashboard',
    signIn: 'Sign in',
    device: 'Demo instrument',
    panel: 'Controls of a made-up instrument',
    atSky: 'looking at the zenith',
    atLoad: 'looking at the load',
    restarting: 'restarting',
    mm: 'mm',
    kelvin: 'K',
    channel: { '2mm': '2 mm', '3mm': '3 mm' },
    by: { '2mm': 'water, 2 mm channel', '3mm': '3 mm channel' },
    start: 'Start recording',
    stop: 'Stop recording',
    toLoad: 'Turn the mirror to the load',
    toSky: 'Return the mirror to the sky',
    restart: 'Restart',
    rows: (n: number) => `${n} rows recorded`,
  },
})
const root = ref<HTMLElement | null>(null)
const visible = useOnScreen(root)

// --- Panel ------------------------------------------------------------------------
// A small instrument that only lives in this section; it reacts like the real one.
const W = 600
const H = 220
const WINDOW_S = 60
const LOAD_K = 303
const RESTART_MS = 2500
const TICK_MS = 90
const CHANNELS: { band: Band; shift: number }[] = [{ band: '2mm', shift: 0 }, { band: '3mm', shift: 1 }]

const pwv = useSitePwv()
const now = ref(0)
/** Moments when the mirror was turned; it starts at the zenith. */
const turns = ref<number[]>([-41, -33])
const silences = ref<{ from: number; to: number }[]>([])
const restarting = ref(false)
const logging = ref(true)
const recorded = ref(1840)
const rows = computed(() => Math.floor(recorded.value))
const kelvins = reactive<Record<Band, number>>({ '2mm': 0, '3mm': 0 })

const looksAtLoad = (time: number) => turns.value.filter((turn) => turn <= time).length % 2 === 1
const onLoad = computed(() => looksAtLoad(now.value))
const status = computed(() => (restarting.value ? t.value.restarting : onLoad.value ? t.value.atLoad : t.value.atSky))

/** Water vapour seen by one channel; a picture, not a measurement. */
const vapour = (time: number, shift: number) =>
  pwv.value * (1 + 0.1 * Math.sin(time / 13) + 0.05 * Math.sin(time / 4.7 + 1) + 0.025 * Math.sin(time / 1.9 + shift)
  + 0.012 * Math.sin(time * 3.1 + shift * 2) * Math.sin(time * 5.3))
/** The load says nothing about the sky, so the last value stays until the mirror returns. */
const shownWater = computed(() => vapour(onLoad.value ? turns.value.at(-1)! : now.value, 0))

const xOf = (time: number) => ((time - now.value + WINDOW_S) / WINDOW_S) * W
const path = (shift: number) => {
  let pen = false
  const scale = (H * 0.5) / pwv.value
  return Array.from({ length: 241 }, (_, i) => {
    const time = now.value - WINDOW_S + (i / 240) * WINDOW_S
    const hidden = looksAtLoad(time) || silences.value.some((gap) => time >= gap.from && time <= gap.to)
    const point = hidden ? '' : `${pen ? 'L' : 'M'}${(i / 240) * W} ${(H - vapour(time, shift) * scale).toFixed(1)}`
    pen = !hidden
    return point
  }).join('')
}
const loadSpans = computed(() => {
  const spans: { x: number; width: number }[] = []
  for (let i = 0; i < turns.value.length; i += 2) {
    const from = Math.max(0, xOf(turns.value[i]))
    const to = Math.min(W, xOf(turns.value[i + 1] ?? now.value))
    if (to > from) spans.push({ x: from, width: to - from })
  }
  return spans
})

const turnMirror = () => { turns.value.push(now.value) }

let restartTimer: ReturnType<typeof setTimeout> | undefined
const restart = () => {
  restarting.value = true
  silences.value.push({ from: now.value, to: Infinity })
  restartTimer = setTimeout(() => {
    silences.value.at(-1)!.to = now.value
    restarting.value = false
    // After a start the mirror returns to the zenith.
    if (onLoad.value) turnMirror()
  }, RESTART_MS)
}

const advance = (seconds: number) => {
  now.value += seconds
  if (logging.value && !restarting.value) recorded.value += seconds
  for (const { band, shift } of CHANNELS) {
    const target = onLoad.value ? LOAD_K : skyTemperature(band, vapour(now.value, shift))
    kelvins[band] += (target - kelvins[band]) * Math.min(1, seconds * 4)
  }
}
for (const { band } of CHANNELS) kelvins[band] = skyTemperature(band, pwv.value)

let timer: ReturnType<typeof setInterval> | undefined
watch(visible, (value) => {
  clearInterval(timer)
  if (!value) return
  // With reduced motion the panel still answers, once a second and without gliding.
  const period = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1000 : TICK_MS
  timer = setInterval(() => advance(period / 1000), period)
})
onBeforeUnmount(() => { clearInterval(timer); clearTimeout(restartTimer) })
</script>

<style scoped>
.cabinet { padding: clamp(70px, 9vw, 130px) var(--gutter); background: var(--surface); }
.wrap { display: grid; grid-template-columns: 1fr 1.2fr; gap: 40px clamp(32px, 6vw, 96px); align-items: center; max-width: 1240px; margin: 0 auto; }
.text p { margin: 20px 0 0; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 26px; margin-top: 30px; }
/* Orange means "order" on this page, so the demo gets an outline. */
.cta { padding: 14px 27px; border: 1px solid var(--accent); border-radius: 999px; color: var(--accent); font-weight: 600; transition: background 0.2s ease, color 0.2s ease; }
.cta:hover { background: var(--accent); color: var(--on-accent); }
.link { color: var(--accent); text-decoration: underline; text-underline-offset: 6px; }
.b2mm { --band: var(--band-2mm); }
.b3mm { --band: var(--band-3mm); }

.panel { padding: 22px; border: 1px solid var(--border); border-radius: 20px; background: var(--bg); box-shadow: var(--shadow-soft); }
.panel-head { display: flex; align-items: center; gap: 10px; }
.panel-head b { color: var(--text-strong); }
.muted { color: var(--muted); font-size: 14px; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: var(--ok); }
.dot.off { background: none; box-shadow: inset 0 0 0 2px var(--muted); }
.reading { margin-left: auto; font-size: 30px; font-weight: 600; letter-spacing: -0.03em; color: var(--text-strong); font-variant-numeric: tabular-nums; }
.reading small { font-size: 16px; }
.panel-body { display: grid; grid-template-columns: 1fr 148px; gap: 22px; margin-top: 14px; }
figure { min-width: 0; margin: 0; }
figure svg { display: block; width: 100%; height: clamp(170px, 19vw, 230px); }
figure path { fill: none; stroke: var(--band); stroke-width: 2; stroke-linejoin: round; }
.grid { stroke: var(--chart-grid); }
.on-load { fill: var(--glow); opacity: 0.2; }
figcaption { display: flex; flex-wrap: wrap; gap: 2px 20px; margin-top: 10px; font-size: 14px; }
figcaption span { color: var(--band); }

.optics svg { display: block; width: 100%; height: auto; }
.horn { fill: var(--surface); stroke: var(--text-strong); stroke-width: 1.5; stroke-linejoin: round; }
.absorber { fill: var(--surface-3); stroke: var(--border-strong); stroke-width: 1.5; stroke-linejoin: round; transition: fill 0.5s ease, stroke 0.5s ease; }
.load .absorber { fill: var(--glow); stroke: var(--glow-strong); }
.plate { fill: var(--text-strong); transform-origin: 92px 70px; transform: rotate(-45deg); transition: transform 0.7s cubic-bezier(0.6, 0, 0.2, 1); }
.load .plate { transform: rotate(45deg); }
.ray { fill: none; stroke: var(--accent); stroke-width: 2.5; stroke-dasharray: 5 5; opacity: 0; transition: opacity 0.25s ease; animation: flow 1.1s linear infinite; }
.load-ray { stroke: var(--glow-strong); }
.optics:not(.load) .sky-ray, .load .load-ray { opacity: 1; transition-delay: 0.5s; }
.off .ray { opacity: 0 !important; }
@keyframes flow { from { stroke-dashoffset: 20; } to { stroke-dashoffset: 0; } }
.optics dl { margin: 8px 0 0; font-variant-numeric: tabular-nums; }
.optics dl div { display: flex; justify-content: space-between; font-size: 15px; }
.optics dt { color: var(--band); }
.optics dd { margin: 0; font-weight: 600; color: var(--text-strong); }

.commands { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
.commands button {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 10px 15px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-strong);
  font-size: 14px;
  cursor: pointer;
}
.commands button:hover { border-color: var(--accent); }
.commands button.on { border-color: var(--ok-border); background: var(--ok-soft); color: var(--ok); }
.commands button:disabled { opacity: 0.55; cursor: default; }
@media (hover: none) { .commands button:hover { border-color: var(--border-strong); } }
.rows { margin-left: auto; align-self: center; font-size: 14px; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) {
  .panel { padding: 18px 16px; }
  .panel-head { flex-wrap: wrap; row-gap: 2px; }
  .panel-body { grid-template-columns: 1fr 104px; gap: 14px; }
  .commands button { flex: 1 1 100%; justify-content: center; min-height: 44px; }
  .rows { margin: 0 auto; }
}
@media (prefers-reduced-motion: reduce) { .ray { animation: none; } .plate { transition: none; } }
@media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } }
</style>
