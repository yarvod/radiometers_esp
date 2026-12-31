<template>
  <section id="uses" ref="root" class="uses" :class="{ seen, still: !visible }">
    <div class="wrap">
      <div class="head">
        <h2>{{ t.title }}</h2>
        <p>{{ t.text }}</p>
      </div>
      <ul>
        <li v-for="(item, i) in t.items" :key="i" :style="{ '--i': i }">
          <svg viewBox="0 0 168 100" aria-hidden="true">
            <template v-if="i === 0">
              <defs><linearGradient id="uses-sky" x1="0" y1="1" x2="0" y2="0"><stop class="near" offset="0" /><stop class="far" offset="1" /></linearGradient></defs>
              <path class="sky" d="M108 36 92 0h52L128 36Z" />
              <path class="line" d="M4 92 40 58l16 13 34-31 14 10h28l12 14 20 28" />
              <path class="strong" d="M103 34c2 10 28 10 30 0M118 42v8" />
            </template>
            <template v-else-if="i === 1">
              <rect v-for="span in OPEN" :key="span[0]" class="open" :x="span[0]" y="8" :width="span[1]" height="78" />
              <path class="line" d="M4 86h160" />
              <path class="strong draw" pathLength="1" d="M4 30c12-10 18 38 32 40s16 2 24-14 12-34 24-28 14 42 28 44 20 2 28-10 12-24 24-26" />
            </template>
            <template v-else-if="i === 2">
              <path class="line" d="M4 90h160" />
              <path class="strong draw" pathLength="1" d="M4 66c10 0 14-26 26-24s14 26 26 24 12-44 26-42 14 34 28 32 12-28 24-28 16 18 30 14" />
              <circle v-for="dot in SONDES" :key="dot[0]" class="sonde" :cx="dot[0]" :cy="dot[1]" r="5" />
            </template>
            <template v-else>
              <path class="line" d="M4 92h160M30 92l8-32 8 32M34 76h8" />
              <path class="strong" d="M30 50c0 9 14 12 20 5M126 14h16v10h-16ZM120 19h-14M162 19h-14" />
              <path class="link" d="m46 48 80-26" />
              <path v-for="drop in DROPS" :key="drop[0]" class="drop" :transform="`translate(${drop[0]} ${drop[1]})`" d="M0-5c3 4 4 5 4 7a4 4 0 0 1-8 0c0-2 1-3 4-7Z" />
            </template>
          </svg>
          <div>
            <h3>{{ item.title }}</h3>
            <p>{{ item.text }}</p>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
const OPEN = [[34, 30], [106, 36]]
/** Two launches a day; the line between them is what the instrument adds. */
const SONDES = [[4, 66], [56, 66], [110, 56], [164, 42]]
const DROPS = [[74, 58], [92, 48], [104, 62]]

const t = useText({
  ru: {
    title: 'Кому пригодится WMK-23',
    text: 'Водяной пар закрывает миллиметровое небо, и его количество меняется по часам. Прибор показывает, что происходит именно над вами.',
    items: [
      { title: 'Выбираете место для телескопа', text: 'Прибор месяцами пишет прозрачность неба на самой площадке, и места можно сравнить по измерениям.' },
      { title: 'Планируете наблюдения', text: 'Оптическая толщина на 2 и 3 мм обновляется каждые десять секунд. Видно, когда небо открыто, и есть чем учесть поглощение в данных телескопа.' },
      { title: 'Следите за влагой в атмосфере', text: 'Зонды обычно запускают дважды в сутки. WMK-23 измеряет осаждённую воду и между запусками, а метеостанция и антенна ГНСС подключаются прямо к нему.' },
      { title: 'Строите линию связи на миллиметровых волнах', text: 'Диапазоны E и D лежат внутри каналов прибора. Измерения показывают, сколько сигнала по пути к спутнику забирает атмосфера в разную погоду.' },
    ],
  },
  en: {
    title: 'Who WMK-23 is for',
    text: 'Water vapour closes the millimetre sky, and its amount changes by the hour. The instrument shows what is happening right above you.',
    items: [
      { title: 'You are choosing a site for a telescope', text: 'The instrument records how transparent the sky is on the site itself, for months, so places can be compared by measurements.' },
      { title: 'You are planning observations', text: 'Opacity at 2 and 3 mm is updated every ten seconds. You see when the sky is open and can account for absorption in the telescope data.' },
      { title: 'You track moisture in the atmosphere', text: 'Radiosondes usually fly twice a day. WMK-23 measures precipitable water between the launches too, and a weather station and a GNSS antenna plug straight into it.' },
      { title: 'You are building a millimetre-wave link', text: 'The E and D bands lie inside the channels of the instrument. The measurements show how much of the signal the atmosphere takes on the way to a satellite in different weather.' },
    ],
  },
})

const root = ref<HTMLElement | null>(null)
const seen = useReveal(root, 0.15)
const visible = useOnScreen(root)
</script>

<style scoped>
.uses { padding: clamp(72px, 9vw, 130px) var(--gutter); }
.wrap { display: grid; grid-template-columns: 1fr 1.55fr; gap: 40px clamp(36px, 7vw, 110px); max-width: 1240px; margin: 0 auto; }
.head { position: sticky; top: 110px; align-self: start; }
.head p { margin: 20px 0 0; }
ul { margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 168px 1fr; gap: 8px clamp(20px, 3vw, 44px); align-items: center; padding: 28px 0; border-top: 1px solid var(--border-strong); }
li:last-child { border-bottom: 1px solid var(--border-strong); }
h3 { margin: 0; font-size: clamp(20px, 1.8vw, 26px); font-weight: 600; line-height: 1.22; letter-spacing: -0.02em; color: var(--text-strong); text-wrap: balance; }
li p { margin: 10px 0 0; font-size: 16px; }

svg { display: block; width: 100%; height: auto; }
svg path, svg circle { fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.line { stroke: var(--border-strong); }
.strong { stroke: var(--text-strong); }
svg .sky { fill: url(#uses-sky); opacity: 0.55; animation: breathe 4s ease-in-out infinite; }
svg stop { stop-color: var(--glow); }
svg .far { stop-opacity: 0; }
.open { fill: var(--accent); opacity: 0.16; }
svg .sonde { fill: var(--glow); stroke: var(--bg); }
.link { stroke: var(--accent); stroke-dasharray: 5 7; animation: send 1.4s linear infinite; }
svg .drop { fill: var(--accent); opacity: 0.55; }
.still * { animation-play-state: paused; }
@keyframes breathe { 50% { opacity: 0.9; } }
@keyframes send { to { stroke-dashoffset: -24; } }

@media (prefers-reduced-motion: no-preference) {
  .draw { stroke-dasharray: 1; stroke-dashoffset: 1; }
  .seen .draw { stroke-dashoffset: 0; transition: stroke-dashoffset 1.8s cubic-bezier(0.5, 0, 0.2, 1) calc(var(--i) * 0.15s); }
}
@media (prefers-reduced-motion: reduce) { .uses * { animation: none !important; } }
@media (max-width: 900px) {
  .wrap { grid-template-columns: 1fr; }
  .head { position: static; }
}
@media (max-width: 560px) {
  li { grid-template-columns: 1fr; padding: 24px 0; }
  svg { width: 150px; }
}
</style>
