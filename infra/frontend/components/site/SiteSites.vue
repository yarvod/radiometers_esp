<template>
  <section id="sites" class="sites">
    <div ref="panorama" class="panorama" :style="{ '--shift': shift }">
      <img src="/site/khulugaisha-panorama.webp" width="2800" height="996" loading="lazy" :alt="t.panorama">
      <div class="caption">
        <h2>{{ t.khulugaisha }}</h2>
        <p>{{ t.khulugaishaText }}</p>
        <p class="coords">{{ t.khulugaishaAt }}</p>
      </div>
    </div>

    <div class="tashanta">
      <div class="text">
        <h2>{{ t.tashanta }}</h2>
        <p>{{ t.tashantaText }}</p>
        <p class="coords">{{ t.tashantaAt }}</p>
        <p class="why">{{ t.why }}</p>
      </div>
      <img src="/site/tashanta.webp" width="1800" height="1355" loading="lazy" :alt="t.roof">
    </div>
  </section>
</template>

<script setup lang="ts">
const t = useText({
  ru: {
    panorama: 'Закат над снежными хребтами Восточного Саяна, вид с пика Хулугайша',
    khulugaisha: 'Пик Хулугайша',
    khulugaishaText: 'Восточный Саян, 2766 м. Измерения здесь начались 17 июля 2026 года.',
    khulugaishaAt: '51,7427° с. ш. 100,9974° в. д.',
    tashanta: 'Ташанта',
    tashantaText: 'Чуйская степь на юге Алтая, 2070 м. Первый прибор начал измерения на этой крыше 21 мая 2026 года. Рядом антенна ГНСС: водяной пар задерживает сигнал спутников, и по этой задержке ту же воду измеряют вторым, независимым способом.',
    tashantaAt: '49,7188° с. ш. 89,1939° в. д.',
    why: 'Место для миллиметрового телескопа выбирают по прозрачности неба. Она меняется по часам и сезонам, поэтому измерять её нужно подолгу и без перерывов.',
    roof: 'WMK-23 и антенна ГНСС на крыше в Ташанте, за ними степь и заснеженные горы',
  },
  en: {
    panorama: 'Sunset over the snowy ridges of the Eastern Sayan, seen from Khulugaisha Peak',
    khulugaisha: 'Khulugaisha Peak',
    khulugaishaText: 'Eastern Sayan, 2766 m. Measurements here began on 17 July 2026.',
    khulugaishaAt: '51.7427° N, 100.9974° E',
    tashanta: 'Tashanta',
    tashantaText: 'The Chuya Steppe in the south of the Altai, 2070 m. The first instrument started measuring on this roof on 21 May 2026. Next to it stands a GNSS antenna: water vapour delays satellite signals, and the delay gives a second, independent measurement of the same water.',
    tashantaAt: '49.7188° N, 89.1939° E',
    why: 'A site for a millimetre telescope is chosen by how transparent its sky is. That changes with the hour and the season, so it has to be measured for a long time and without gaps.',
    roof: 'WMK-23 and a GNSS antenna on a roof in Tashanta, with the steppe and snowy mountains behind them',
  },
})
const panorama = ref<HTMLElement | null>(null)
/** 0 when the panorama enters the window from below, 1 when it leaves at the top. */
const shift = ref(0.5)

const onScroll = () => {
  const box = panorama.value!.getBoundingClientRect()
  shift.value = Math.min(1, Math.max(0, 1 - (box.top + box.height) / (window.innerHeight + box.height)))
}
onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll))
</script>

<style scoped>
/* Scrolling the page turns the head along the ridge. */
.panorama { position: relative; height: min(88vh, 62vw); min-height: 480px; overflow: hidden; background: #22344f; color: #fff; }
.panorama img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: calc(var(--shift) * 100%) 50%; }
.panorama::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to top, rgba(8, 17, 31, 0.85), transparent 48%); }
.caption { position: absolute; z-index: 1; left: var(--gutter); right: var(--gutter); bottom: clamp(28px, 5vw, 64px); }
.caption h2 { color: #fff; }
.caption p { margin: 12px 0 0; max-width: 34em; }
.coords { font-size: 15px !important; font-variant-numeric: tabular-nums; opacity: 0.8; }

.tashanta { display: grid; grid-template-columns: 1fr 1.45fr; gap: 32px clamp(32px, 5vw, 80px); align-items: center; max-width: 1400px; margin: 0 auto; padding: clamp(64px, 9vw, 130px) var(--gutter); }
.tashanta img { display: block; width: 100%; height: auto; border-radius: 20px; }
.text p { margin: 20px 0 0; }
.text .coords { margin-top: 12px; }
.text .why { padding-top: 20px; border-top: 1px solid var(--border-strong); }

@media (max-width: 900px) {
  .tashanta { grid-template-columns: 1fr; }
  .tashanta img { order: -1; }
}
@media (max-width: 600px) { .panorama { height: 68svh; } }
</style>
