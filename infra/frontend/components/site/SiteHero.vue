<template>
  <section ref="root" class="hero" :style="{ '--haze': haze }">
    <div class="scene" aria-hidden="true">
      <div class="photo">
        <picture v-for="mode in (['day', 'night'] as const)" :key="mode" :class="mode">
          <source media="(max-width: 760px)" :srcset="`/site/hero-m-${mode}.webp`">
          <img ref="photos" :src="`/site/hero-${mode}.webp`" alt="" fetchpriority="high">
        </picture>
      </div>
      <canvas ref="skyCanvas" class="sky" />
      <div class="haze" />
      <canvas ref="beamCanvas" />
      <div class="shade" />
    </div>

    <div ref="content" class="content">
      <h1>{{ t.title }}</h1>
      <p class="lead">{{ t.lead }}</p>
      <div class="actions">
        <NuxtLink to="/demo" class="cta">{{ t.demo }}</NuxtLink>
        <a href="#instrument" class="more">{{ t.inside }}</a>
      </div>

      <div class="water">
        <div class="water-head">
          <label for="hero-pwv">{{ t.vapour }}</label>
          <output for="hero-pwv">{{ num(pwv, 1) }}<small> {{ t.mm }}</small></output>
        </div>
        <SitePwvSlider id="hero-pwv" v-model="pwv" on-photo />
        <p class="water-note">{{ note }}</p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { bandTransmission } from '~/utils/atmosphereModel'
import { createHeroScene } from '~/utils/heroScene'

const pwv = useSitePwv()
const { theme } = useTheme()
const { num } = useLocale()
const t = useText({
  ru: {
    title: 'Сколько воды между нами и\u00a0космосом',
    lead: 'Радиометр WMK-23 круглые сутки смотрит в зенит на волнах 2 и 3\u00a0мм и каждые десять секунд измеряет, насколько прозрачна атмосфера для радиотелескопов.',
    demo: 'Открыть демо кабинета',
    inside: 'Как устроен прибор',
    vapour: 'Водяной пар над прибором',
    mm: 'мм',
    through: (two: string, three: string) => `До земли доходит ${two} излучения на 2 мм и ${three} на 3 мм.`,
    weather: ['Сухой мороз в горах.', 'Хорошие условия для наблюдений.', 'Влажный летний день.', 'Душно, как перед грозой.'],
  },
  en: {
    title: 'How much water lies between us and\u00a0space',
    lead: 'Day and night, the WMK-23 radiometer looks at the zenith at wavelengths of 2 and 3\u00a0mm. Every ten seconds it measures how transparent the atmosphere is for radio telescopes.',
    demo: 'Open the demo dashboard',
    inside: 'How it works',
    vapour: 'Water vapour above the instrument',
    mm: 'mm',
    through: (two: string, three: string) => `${two} of the radiation reaches the ground at 2 mm and ${three} at 3 mm.`,
    weather: ['Dry frost in the mountains.', 'Good observing conditions.', 'A humid summer day.', 'Muggy, as before a thunderstorm.'],
  },
})

const root = ref<HTMLElement | null>(null)
const photos = ref<HTMLImageElement[]>([])
const content = ref<HTMLElement | null>(null)
const skyCanvas = ref<HTMLCanvasElement | null>(null)
const beamCanvas = ref<HTMLCanvasElement | null>(null)
const visible = useOnScreen(root)

const haze = computed(() => (1 - bandTransmission('2mm', pwv.value)).toFixed(3))
const percent = (value: number) => `${Math.round(value * 100)}%`
const note = computed(() => {
  const kind = [2, 7, 16].filter((limit) => pwv.value >= limit).length
  return `${t.value.weather[kind]} ${t.value.through(percent(bandTransmission('2mm', pwv.value)), percent(bandTransmission('3mm', pwv.value)))}`
})

let scene: ReturnType<typeof createHeroScene> | null = null

onMounted(() => {
  scene = createHeroScene({
    root: root.value!,
    photo: photos.value[0],
    text: content.value!,
    sky: skyCanvas.value!,
    beam: beamCanvas.value!,
    still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  })
  scene.setPwv(pwv.value)
  scene.setNight(document.documentElement.dataset.theme === 'dark')
})
onBeforeUnmount(() => scene?.destroy())

watch(pwv, (value) => scene?.setPwv(value))
watch(theme, (value) => scene?.setNight(value === 'dark'))
watch(visible, (value) => scene?.setRunning(value))
</script>

<style scoped>
/* The text lies on a photo in both themes, so its colours do not come from the theme. */
.hero {
  position: relative;
  display: flex;
  align-items: center;
  min-height: max(100svh, 680px);
  color: #fff;
  background: linear-gradient(#1d3c64, #35557d 62%, #26364c 74%, #1d2a3c);
}
:global([data-theme='dark'] .hero) { background: linear-gradient(#1f2d46, #33486e 60%, #202a3b 74%, #141c29); }
.scene, .scene > * { position: absolute; inset: 0; }
.scene { overflow: hidden; }
/* The photo moves left, so that all instruments stand clear of the text. */
.photo { left: -14%; right: 14%; mask-image: linear-gradient(to right, #000 70%, transparent); }
.photo picture { position: absolute; inset: 0; }
.scene img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 88%; }
.scene canvas { width: 100%; height: 100%; }
.night { opacity: 0; }
:global([data-theme='dark'] .hero .night) { opacity: 1; }
.haze {
  background: linear-gradient(to top, rgba(226, 235, 243, 0.95) 12%, rgba(205, 220, 233, 0.75) 45%, rgba(190, 208, 224, 0.35));
  opacity: calc(var(--haze) * 1.1);
}
:global([data-theme='dark'] .hero .haze) { filter: brightness(0.42) saturate(1.3); }
.shade { background: linear-gradient(255deg, rgba(14, 42, 78, 0.78) 8%, rgba(14, 42, 78, 0.5) 38%, transparent 62%), linear-gradient(rgba(14, 42, 78, 0.35), transparent 22%); }
:global([data-theme='dark'] .hero .shade) { opacity: 0.45; }

.content {
  position: relative;
  width: min(540px, 38vw);
  margin: 88px clamp(20px, 4vw, 64px) 64px auto;
}
h1 {
  margin: 0;
  font-size: clamp(38px, 4.5vw, 70px);
  font-weight: 600;
  line-height: 1.04;
  letter-spacing: -0.035em;
  text-wrap: balance;
}
.lead { margin: 22px 0 0; max-width: 31em; font-size: clamp(16px, 1.25vw, 19px); line-height: 1.55; color: rgba(255, 255, 255, 0.92); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 26px; margin-top: 30px; }
.cta {
  padding: 15px 26px;
  border-radius: 999px;
  background: #ffb27d;
  color: #2a1405;
  font-weight: 600;
  transition: background 0.2s ease, transform 0.2s ease;
}
.cta:hover { background: #ffc79f; transform: translateY(-1px); }
.more { color: #fff; text-decoration: underline; text-decoration-color: rgba(255, 255, 255, 0.45); text-underline-offset: 6px; }
.more:hover { text-decoration-color: #fff; }
.cta:focus-visible, .more:focus-visible { outline: 2px solid #fff; outline-offset: 4px; }

.water { margin-top: clamp(32px, 6vh, 60px); padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.28); }
.water-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.water-head label { font-size: 15px; color: rgba(255, 255, 255, 0.88); }
.water-head output { font-size: 34px; font-weight: 600; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.water-head small { font-size: 17px; font-weight: 500; }
.water-note { min-height: 3em; margin: 10px 0 0; font-size: 14px; line-height: 1.5; color: rgba(255, 255, 255, 0.88); }

@media (max-width: 760px) {
  .hero { align-items: flex-start; min-height: 0; background: #5f86ab; }
  :global([data-theme='dark'] .hero) { background: #1f2d46; }
  .photo { inset: auto 0 0; height: calc(100vw * 1.24); mask-image: none; }
  .scene img { object-position: 50% 40%; mask-image: linear-gradient(transparent, #000 26%); }
  .shade { background: linear-gradient(rgba(14, 42, 78, 0.55), rgba(14, 42, 78, 0.42) 58%, transparent 74%); }
  .content { width: auto; margin: 0; padding: 96px 20px calc(100vw * 0.98); }
  h1 { font-size: clamp(36px, 11vw, 52px); }
}
</style>
