<template>
  <section id="data" ref="root" class="data">
    <div class="intro">
      <h2>{{ t.title }}</h2>
      <p>{{ t.lead }}</p>
    </div>

    <div class="exhibit" :class="{ idle: !running }">
      <div ref="stage" class="stage" aria-hidden="true">
        <svg :viewBox="`0 0 ${width} ${STAGE_H}`">
          <defs>
            <linearGradient id="data-beam" x1="0" y1="0" x2="0" y2="1">
              <stop class="beam-far" offset="0.1" /><stop class="beam-near" offset="1" />
            </linearGradient>
          </defs>
          <g v-for="way in WAYS" :key="way" class="line" :class="{ on: way === chosen }">
            <path :d="lines[way]" />
            <circle :cx="ends[way]" :cy="STAGE_H" r="6" />
          </g>
          <g class="instrument" :transform="`translate(${width / 2} ${BOX_Y}) scale(${scale})`">
            <path d="M-19 0L-40 -76H40L19 0Z" fill="url(#data-beam)" />
            <path class="ribs" d="M-58 -10V0M-50 -10V0M-42 -10V0M-34 -10V0M-26 -10V0M26 -10V0M34 -10V0M42 -10V0M50 -10V0M58 -10V0" />
            <rect class="case" x="-64" y="12" width="128" height="68" rx="6" />
            <rect class="case" x="-70" y="0" width="140" height="14" rx="4" />
            <rect class="window" x="-20" y="-3" width="40" height="6" rx="3" />
            <path class="ray b2mm" d="M-6 -70V52H-36" />
            <path class="ray b3mm" d="M6 -70V40H-36" />
            <path class="case" d="M-56 40h8l13-9v30l-13-9h-8Z" />
            <path class="mirror" d="M-15 61L15 31" />
            <path class="board" d="M30 32h22M30 42h22M30 52h12" />
            <rect class="case" x="-73" y="46" width="9" height="16" rx="2" /><rect class="case" x="64" y="46" width="9" height="16" rx="2" />
            <text y="102">WMK-23</text>
          </g>
        </svg>
        <i
          v-for="packet in packets"
          :key="packet.id"
          class="packet"
          :class="packet.look"
          :style="{ offsetPath: `path('${lines[packet.way]}')` }"
          @animationend="land(packet)"
        />
      </div>

      <div role="tablist" class="ways" :aria-label="t.choose" @keydown="onTabKey">
        <button
          v-for="way in WAYS"
          :id="`data-tab-${way}`"
          :key="way"
          type="button"
          role="tab"
          :aria-selected="way === chosen"
          :aria-controls="`data-way-${way}`"
          :tabindex="way === chosen ? 0 : -1"
          @click="chosen = way"
        >
          <b>{{ NAMES[way] }}</b> <span>{{ t.way[way] }}</span>
        </button>
      </div>

      <!-- Both panels are always laid out and have equal rows, so the page never changes its height. -->
      <div class="terminal">
        <div id="data-way-s3" role="tabpanel" aria-labelledby="data-tab-s3" class="panel" :class="{ shown: chosen === 's3' }">
          <ul class="tail">
            <li v-for="file in files" :key="file.index"><b>{{ file.key.padEnd(40) }}</b><span class="size">{{ file.size }}</span></li>
          </ul>
          <div class="sheet" tabindex="0" role="region" :aria-label="t.sheet">
            <code class="row">{{ head.key }}</code>
            <code v-for="(line, i) in head.lines" :key="i" class="row"><span v-for="(cell, j) in line" :key="j">{{ j ? ',' : '' }}{{ cell }}</span></code>
          </div>
        </div>
        <div id="data-way-mqtt" role="tabpanel" aria-labelledby="data-tab-mqtt" class="panel" :class="{ shown: chosen === 'mqtt' }">
          <code class="json"><span v-for="(line, i) in json" :key="i" class="row">{{ line.indent }}<template v-if="line.key"><i>"{{ line.key }}"</i>: </template><span :key="line.value" class="value" :class="line.tone">{{ line.value }}</span>{{ line.comma }}</span></code>
          <ul class="tail">
            <li v-for="entry in log" :key="entry.id"><b>{{ entry.topic }}</b> {{ entry.body }}</li>
          </ul>
        </div>
        <p>{{ t.caption }}</p>
      </div>
    </div>

    <div class="columns">
      <div v-for="way in WAYS" :key="way">
        <h3>{{ t.about[way].title }}</h3>
        <p>{{ t.about[way].text }}</p>
      </div>
    </div>
    <p class="broker">{{ t.broker }}</p>
  </section>
</template>

<script setup lang="ts">
import { CYCLE_S, fileHead, jsonLines, LIVE_FROM_S, logLine, measureMessage, stateMessage, storedFile, type LogLine } from '~/utils/siteStream'

type Way = 's3' | 'mqtt'
const WAYS: Way[] = ['s3', 'mqtt']
const NAMES: Record<Way, string> = { s3: 'S3', mqtt: 'MQTT' }

const t = useText({
  ru: {
    title: 'Данные приходят туда, где вы с\u00a0ними работаете',
    lead: 'Прибор сам отправляет измерения двумя путями: файлами в S3-хранилище и живым потоком по MQTT. Адреса задаёте вы, наши или свои.',
    choose: 'Куда прибор отправляет данные',
    way: { s3: 'файл CSV каждый час', mqtt: 'JSON каждые десять секунд' },
    sheet: 'Первые строки файла измерений',
    caption: 'Пример с вымышленным прибором, поля настоящие.',
    about: {
      s3: { title: 'Файлы в S3', text: 'Раз в час прибор закрывает файл CSV и кладёт его в бакет. Если связь пропала, файлы ждут на карте памяти и уходят позже. Подойдёт S3-совместимое хранилище, например MinIO.' },
      mqtt: { title: 'Поток по MQTT', text: 'Каждое измерение приходит отдельным сообщением JSON: сигнал каналов, температуры, погода, координаты и время UTC. В обратную сторону прибор принимает команды, поэтому управлять им можно и из своей программы.' },
    },
    broker: 'Кабинет получает живые данные через наш брокер. Если указать в приборе свой, поток и управление переходят к вашей программе. Для HTTPS и MQTTS на сервере нужен сертификат Let’s Encrypt.',
  },
  en: {
    title: 'Your data arrives where you work with it',
    lead: 'The instrument sends its measurements by two routes: as files to S3 storage and as a live stream over MQTT. You set the addresses, ours or your own.',
    choose: 'Where the instrument sends its data',
    way: { s3: 'a CSV file every hour', mqtt: 'JSON every ten seconds' },
    sheet: 'First lines of a measurement file',
    caption: 'An example with a made-up instrument, the fields are real.',
    about: {
      s3: { title: 'Files in S3', text: 'Once an hour the instrument closes a CSV file and puts it in the bucket. If the connection drops, the files wait on the memory card and leave later. S3-compatible storage such as MinIO will do.' },
      mqtt: { title: 'Stream over MQTT', text: 'Every measurement arrives as a separate JSON message: channel signals, temperatures, weather, coordinates and UTC time. The instrument also listens for commands, so your own program can control it.' },
    },
    broker: 'The dashboard gets live data through our broker. Point the instrument at your own broker, and the stream and the controls move to your program. HTTPS and MQTTS need a Let’s Encrypt certificate on the server.',
  },
})

const chosen = ref<Way>('mqtt')
const onTabKey = async (event: KeyboardEvent) => {
  const other = WAYS.find((way) => way !== chosen.value)!
  const next = { ArrowLeft: other, ArrowRight: other, Home: WAYS[0], End: WAYS[1] }[event.key]
  if (!next) return
  event.preventDefault()
  chosen.value = next
  await nextTick()
  document.getElementById(`data-tab-${next}`)?.focus({ preventScroll: true })
}

// --- Picture ----------------------------------------------------------------------
// One unit of the drawing is one pixel: the packets fly along the same paths in CSS.
const STAGE_H = 168
const BOX_Y = 58
const stage = ref<HTMLElement | null>(null)
const width = ref(1240)
const scale = computed(() => (width.value < 560 ? 0.8 : 1))
const ends = computed<Record<Way, number>>(() => ({ s3: width.value / 4, mqtt: (width.value * 3) / 4 }))
const lines = computed(() => {
  const line = (way: Way, side: number) => {
    const from = width.value / 2 + side * 73 * scale.value
    const to = ends.value[way]
    const y = BOX_Y + 54 * scale.value
    const bend = Math.min(26, Math.abs(to - from))
    return `M${from} ${y}H${to - side * bend}Q${to} ${y} ${to} ${y + bend}V${STAGE_H}`
  }
  return { s3: line('s3', -1), mqtt: line('mqtt', 1) }
})

type Packet = { id: number; way: Way; look: string; arrive: () => void }
const packets = ref<Packet[]>([])
let packetId = 0
/** What a packet carries appears when it lands. */
const send = (way: Way, look: string, arrive: () => void) => { packets.value.push({ id: ++packetId, way, look, arrive }) }
const land = (packet: Packet) => {
  packets.value = packets.value.filter(({ id }) => id !== packet.id)
  packet.arrive()
}

// --- Stream -----------------------------------------------------------------------
/** Lines in a panel: the JSON message, the file with its name and header, the lists. */
const ROWS = 14
const BEAT_MS = 1250
/** The stream stops by itself after twenty seconds on the screen. */
const BEATS = 16

const pwv = useSitePwv()
let cycle = -ROWS / 2
let entryId = 0
const seconds = () => LIVE_FROM_S + cycle * CYCLE_S
const latest = shallowRef<object>({})
const json = computed(() => jsonLines(latest.value))
const log = ref<(LogLine & { id: number })[]>([])
const write = (line: LogLine) => { log.value = [...log.value, { ...line, id: ++entryId }].slice(-ROWS) }

const measured = () => {
  cycle++
  latest.value = measureMessage(seconds(), pwv.value)
  write(logLine('measure', latest.value))
}
const reported = () => write(logLine('state', stateMessage(seconds(), pwv.value)))
while (cycle < 0) { measured(); reported() }

const newest = ref(23)
const files = computed(() => Array.from({ length: ROWS }, (_, i) => storedFile(newest.value - ROWS + 1 + i)))
const head = computed(() => fileHead(newest.value, pwv.value, ROWS - 2))

const root = ref<HTMLElement | null>(null)
const visible = useOnScreen(root)
const still = ref(false)
const beatsLeft = ref(BEATS)
const running = computed(() => visible.value && !still.value && beatsLeft.value > 0)

const tick = () => {
  const beat = BEATS - beatsLeft.value--
  if (beat % 2) send('mqtt', 'small', reported)
  else send('mqtt', 'dot', measured)
  if (beat % 4 === 1) send('s3', 'file', () => { newest.value++ })
}
let timer: ReturnType<typeof setInterval> | undefined
watch(running, (value) => {
  clearInterval(timer)
  if (value) timer = setInterval(tick, BEAT_MS)
})
// The first look at the other way gives the stream one more run.
watch(chosen, () => { beatsLeft.value = BEATS }, { once: true })

let sizes: ResizeObserver | undefined
onMounted(() => {
  still.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  sizes = new ResizeObserver(([entry]) => { width.value = Math.round(entry.contentRect.width) })
  sizes.observe(stage.value!)
})
onBeforeUnmount(() => { clearInterval(timer); sizes?.disconnect() })
</script>

<style scoped>
.data { padding: clamp(64px, 5.2vw, 84px) var(--gutter) clamp(56px, 4.6vw, 72px); }
.intro { display: grid; grid-template-columns: 1.6fr 1fr; gap: 20px 64px; align-items: end; max-width: 1240px; margin: 0 auto 26px; }
.intro p { margin: 0; }
.exhibit { max-width: 1240px; margin: 0 auto; }
.b2mm { --band: var(--band-2mm); }
.b3mm { --band: color-mix(in srgb, var(--band-3mm) 80%, var(--text-strong)); }

/* Way of the data */
.stage { position: relative; height: 168px; }
.stage svg { display: block; width: 100%; height: 100%; }
.line path { fill: none; stroke: var(--border-strong); stroke-width: 2; }
.line circle { fill: var(--border-strong); }
.line.on path { stroke: var(--accent); stroke-width: 3; }
.line.on circle { fill: var(--accent); }
.beam-far { stop-color: var(--accent); stop-opacity: 0; }
.beam-near { stop-color: var(--accent); stop-opacity: 0.3; }
.case { fill: var(--surface); stroke: var(--text-strong); stroke-width: 1.5; stroke-linejoin: round; }
.ribs { stroke: var(--text-strong); stroke-width: 2.5; }
.window { fill: var(--accent); }
.board { stroke: var(--muted); stroke-width: 2; }
.mirror { stroke: var(--text-strong); stroke-width: 4; stroke-linecap: round; }
.ray { fill: none; stroke: var(--band); stroke-width: 2; stroke-dasharray: 5 5; animation: flow 1.1s linear infinite; }
.idle .ray { animation-play-state: paused; }
@keyframes flow { from { stroke-dashoffset: 20; } to { stroke-dashoffset: 0; } }
.instrument text { fill: var(--text-strong); font-size: 17px; font-weight: 600; text-anchor: middle; }

.packet { position: absolute; top: 0; left: 0; width: 12px; height: 12px; border-radius: 50%; background: var(--glow-strong); offset-rotate: 0deg; animation: travel 1.1s cubic-bezier(0.5, 0, 0.6, 1) both; }
.packet.small { width: 7px; height: 7px; }
.packet.file { width: 20px; height: 25px; border-radius: 3px 9px 3px 3px; background: linear-gradient(var(--on-glow) 0 0) 5px 10px / 10px 2px no-repeat, linear-gradient(var(--on-glow) 0 0) 5px 15px / 10px 2px no-repeat, var(--glow); animation-duration: 1.7s; }
@keyframes travel { from { offset-distance: 0%; opacity: 0; } 12%, 90% { opacity: 1; } to { offset-distance: 100%; opacity: 0; } }

/* Terminal */
.ways { display: grid; grid-template-columns: 1fr 1fr; }
.ways button { display: grid; align-content: start; justify-items: center; padding: 11px 12px 12px; border: 1px solid var(--border); border-radius: 20px 20px 0 0; color: var(--muted); transition: background 0.2s ease, color 0.2s ease; }
.ways b { font-size: clamp(21px, 1.9vw, 26px); font-weight: 600; line-height: 1.2; letter-spacing: -0.025em; }
.ways span { font-size: 15px; line-height: 1.35; text-wrap: balance; }
.ways button:hover { color: var(--text-strong); }
.ways [aria-selected='true'] { border-bottom-color: var(--surface); background: var(--surface); color: var(--text); }
.ways [aria-selected='true'] b { color: var(--text-strong); }
:is(.ways button, .sheet):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.terminal { --row: 20px; --type: 13px; display: grid; padding: 20px clamp(14px, 2.2vw, 28px) 14px; border: 1px solid var(--border); border-top: 0; border-radius: 0 0 20px 20px; background: var(--surface); }
.terminal p { margin: 12px 0 0; font-size: 13px; line-height: 20px; color: var(--muted); }
.panel { grid-area: 1 / 1; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 20px clamp(24px, 4vw, 56px); visibility: hidden; }
.panel.shown { visibility: visible; }
.panel :is(code, ul) { font: var(--type)/var(--row) ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace; }
.panel :is(.json, .sheet, .tail) { height: calc(14 * var(--row)); }
.row { display: block; white-space: pre; }
.json i { font-style: normal; color: var(--muted); }
.value { border-radius: 4px; color: var(--text-strong); }
.value.string { color: var(--ok); }
.value:is(.b2mm, .b3mm) { color: var(--band); font-weight: 600; }

/* The newest line is at the bottom and always in sight. */
.tail { display: flex; flex-direction: column; justify-content: flex-end; margin: 0; padding: 0; overflow: hidden; list-style: none; color: var(--muted); }
.tail li { flex: none; overflow: hidden; white-space: pre; text-overflow: ellipsis; }
.tail b { font-weight: 500; color: var(--text-strong); }
.sheet { overflow: auto hidden; scrollbar-width: none; mask-image: linear-gradient(to left, transparent, #000 48px); }
.sheet .row { width: max-content; padding-right: 48px; color: var(--text); }
.sheet .row:nth-child(-n + 2) { color: var(--muted); }
.sheet .row:nth-child(n + 3) :is(:nth-child(4), :nth-child(12)) { color: var(--band-2mm); }
.sheet .row:nth-child(n + 3) :is(:nth-child(5), :nth-child(13)) { color: color-mix(in srgb, var(--band-3mm) 80%, var(--text-strong)); }

/* What has just arrived lights up for a moment. */
.value, .tail li { animation: arrive 1.3s ease-out; }
@keyframes arrive { from { background-color: var(--accent-soft); } }

.columns { display: grid; grid-template-columns: 1fr 1fr; gap: 28px clamp(32px, 6vw, 96px); max-width: 1240px; margin: 36px auto 0; }
.columns > div { padding-top: 16px; border-top: 1px solid var(--border-strong); }
h3 { margin: 0; font-size: clamp(19px, 1.5vw, 22px); font-weight: 600; line-height: 1.3; letter-spacing: -0.02em; color: var(--text-strong); }
.columns p { margin: 6px 0 0; }
.data .broker { max-width: 1240px; margin: 18px auto 0; font-size: 15px; color: var(--muted); }

@media (max-width: 1100px) { .terminal { --type: 12px; } }
@media (max-width: 800px) {
  .intro, .panel { grid-template-columns: minmax(0, 1fr); }
  .panel .tail { height: calc(5 * var(--row)); }
}
@media (max-width: 640px) { .columns { grid-template-columns: 1fr; } }
@media (max-width: 430px) { .terminal { --type: 11.5px; } }
@media (max-width: 380px) { .size { display: none; } }
@media (prefers-reduced-motion: reduce) { .ray, .value, .tail li { animation: none; } }
</style>
