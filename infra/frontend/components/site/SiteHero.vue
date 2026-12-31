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
        <a href="#order" class="cta">{{ t.order }}</a>
        <NuxtLink to="/demo" class="try">{{ t.demo }}</NuxtLink>
      </div>
      <p class="hint">{{ t.hint }}</p>

      <ul class="offer">
        <li v-for="item in t.offer" :key="item.href"><a :href="item.href"><b>{{ item.name }}</b><span>{{ item.text }}</span></a></li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { bandTransmission } from '~/utils/atmosphereModel'
import { createHeroScene } from '~/utils/heroScene'

const pwv = useSitePwv()
const { theme } = useTheme()
const t = useText({
  ru: {
    title: 'Прибор, который измеряет прозрачность неба',
    lead: 'Поставьте радиометр WMK-23 на своей площадке. Он круглые сутки измеряет водяной пар на волнах 2 и 3\u00a0мм, а вы управляете им из личного кабинета и получаете данные в S3 или по MQTT.',
    order: 'Заказать прибор',
    demo: 'Попробовать кабинет',
    hint: 'Демо открывается без регистрации.',
    offer: [
      { href: '#instrument', name: 'Прибор', text: 'герметичный, 2 кг, работает на крыше без людей' },
      { href: '#cabinet', name: 'Кабинет', text: 'графики, карта и управление в браузере' },
      { href: '#data', name: 'Данные', text: 'файлы в S3 и живой поток по MQTT' },
    ],
  },
  en: {
    title: 'The instrument that measures how transparent the sky\u00a0is',
    lead: 'Put the WMK-23 radiometer on your site. It measures water vapour at 2 and 3\u00a0mm around the clock, while you control it from a web dashboard and receive the data in S3 or over MQTT.',
    order: 'Order the instrument',
    demo: 'Try the dashboard',
    hint: 'The demo opens without an account.',
    offer: [
      { href: '#instrument', name: 'Instrument', text: 'sealed, 2 kg, works on a rooftop on its own' },
      { href: '#cabinet', name: 'Dashboard', text: 'charts, a map and controls in your browser' },
      { href: '#data', name: 'Data', text: 'files in S3 and a live stream over MQTT' },
    ],
  },
})

const root = ref<HTMLElement | null>(null)
const photos = ref<HTMLImageElement[]>([])
const content = ref<HTMLElement | null>(null)
const skyCanvas = ref<HTMLCanvasElement | null>(null)
const beamCanvas = ref<HTMLCanvasElement | null>(null)
const visible = useOnScreen(root)

const haze = computed(() => (1 - bandTransmission('2mm', pwv.value)).toFixed(3))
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
  font-size: clamp(34px, 3.7vw, 58px);
  font-weight: 600;
  line-height: 1.08;
  letter-spacing: -0.035em;
  text-wrap: balance;
}
.lead { margin: 22px 0 0; max-width: 31em; font-size: clamp(16px, 1.25vw, 19px); line-height: 1.55; color: rgba(255, 255, 255, 0.92); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 14px; margin-top: 30px; }
.cta {
  padding: 15px 26px;
  border-radius: 999px;
  background: #ffb27d;
  color: #2a1405;
  font-weight: 600;
  transition: background 0.2s ease, transform 0.2s ease;
}
.cta:hover { background: #ffc79f; transform: translateY(-1px); }
.try {
  padding: 14px 24px;
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 999px;
  color: #fff;
  font-weight: 500;
  transition: background 0.2s ease, border-color 0.2s ease;
}
.try:hover { border-color: #fff; background: rgba(255, 255, 255, 0.14); }
.hint { margin: 12px 0 0; font-size: 14px !important; color: rgba(255, 255, 255, 0.82); }
.cta:focus-visible, .try:focus-visible, .offer a:focus-visible { outline: 2px solid #fff; outline-offset: 4px; }

.offer { margin: clamp(28px, 5vh, 52px) 0 0; padding: 0; list-style: none; border-bottom: 1px solid rgba(255, 255, 255, 0.28); }
.offer a { display: grid; grid-template-columns: 6.6em 1fr; gap: 2px 16px; padding: 13px 0; border-top: 1px solid rgba(255, 255, 255, 0.28); color: #fff; font-size: 16px; line-height: 1.4; }
.offer b { font-weight: 600; }
.offer span { color: rgba(255, 255, 255, 0.88); }
.offer a:hover span { text-decoration: underline; text-decoration-color: rgba(255, 255, 255, 0.5); text-underline-offset: 5px; }

@media (max-width: 760px) {
  .hero { align-items: flex-start; min-height: 0; background: #5f86ab; }
  :global([data-theme='dark'] .hero) { background: #1f2d46; }
  .photo { inset: auto 0 0; height: calc(100vw * 1.24); mask-image: none; }
  .scene img { object-position: 50% 40%; mask-image: linear-gradient(transparent, #000 26%); }
  .shade { background: linear-gradient(rgba(14, 42, 78, 0.55), rgba(14, 42, 78, 0.42) 58%, transparent 74%); }
  .content { width: auto; margin: 0; padding: 96px 20px calc(100vw * 0.98); }
  h1 { font-size: clamp(32px, 9.6vw, 52px); }
}
</style>
