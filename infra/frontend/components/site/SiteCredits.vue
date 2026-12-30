<template>
  <section class="credits">
    <div class="patent">
      <a class="certificate" href="/site/patent.webp" target="_blank" rel="noopener">
        <img src="/site/patent.webp" width="760" height="1073" loading="lazy" :alt="t.scan">
      </a>
      <div>
        <h2>{{ t.patent }}</h2>
        <p class="title">{{ t.title }}</p>
        <dl>
          <div v-for="fact in t.facts" :key="fact[0]"><dt>{{ fact[0] }}</dt><dd>{{ fact[1] }}</dd></div>
        </dl>
      </div>
    </div>

    <footer>
      <div class="brand"><BrandMark /><span>astro-lab</span></div>
      <p>{{ t.made }}</p>
      <p class="contact">{{ t.contact }}<br><a href="mailto:yaromir@asc.rssi.ru">yaromir@asc.rssi.ru</a></p>
    </footer>
  </section>
</template>

<script setup lang="ts">
const t = useText({
  ru: {
    scan: 'Патент на изобретение № 2875952',
    patent: 'Патент № 2875952',
    title: '«Автономный радиометрический модуль для непрерывного измерения количества осаждённого водяного пара в атмосфере»',
    facts: [
      ['Патентообладатель', 'Институт астрономии РАН'],
      ['Авторы', 'Я. О. Водзяновский, А. М. Мамутин, Е. А. Копылов'],
      ['Приоритет', '29 июня 2026 года'],
      ['Зарегистрирован', '15 декабря 2026 года'],
    ],
    made: 'Прибор создан в Институте астрономии РАН вместе с Астрокосмическим центром ФИАН, ГАИШ МГУ и компанией «Термостатика» при поддержке гранта РНФ № 23-72-00041.',
    contact: 'Связаться с авторами:',
  },
  en: {
    scan: 'Russian patent for invention No. 2875952',
    patent: 'Russian patent No. 2875952',
    title: '“Autonomous radiometric module for continuous measurement of precipitable water vapour in the atmosphere”',
    facts: [
      ['Holder', 'Institute of Astronomy, Russian Academy of Sciences'],
      ['Inventors', 'Ya. O. Vodzyanovskiy, A. M. Mamutin, E. A. Kopylov'],
      ['Priority date', '29 June 2026'],
      ['Registered', '15 December 2026'],
    ],
    made: 'The instrument was created at the Institute of Astronomy of the Russian Academy of Sciences together with the Astro Space Center of the Lebedev Physical Institute, the Sternberg Astronomical Institute of Moscow State University and Termostatika, supported by Russian Science Foundation grant No. 23-72-00041.',
    contact: 'Contact the authors:',
  },
})
</script>

<style scoped>
.credits { padding: clamp(70px, 9vw, 130px) var(--gutter) 40px; }
.patent { display: grid; grid-template-columns: minmax(200px, 320px) 1fr; gap: 40px clamp(36px, 7vw, 110px); align-items: center; max-width: 1240px; margin: 0 auto; }
.certificate { display: block; perspective: 1100px; }
.certificate img { display: block; width: 100%; height: auto; border-radius: 4px; box-shadow: var(--shadow-soft); transform: rotate(-2.5deg); transition: transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1); }
.certificate:hover img, .certificate:focus-visible img { transform: rotateY(7deg) scale(1.02); }
:global([data-theme='dark'] .certificate img) { filter: brightness(0.86); }
.title { max-width: 32em; margin: 18px 0 0; }
dl { margin: 28px 0 0; }
dl div { display: grid; grid-template-columns: 11em 1fr; gap: 4px 16px; padding: 11px 0; border-top: 1px solid var(--border); }
dt { color: var(--muted); }
dd { margin: 0; color: var(--text-strong); }

footer { display: grid; grid-template-columns: auto 1fr auto; gap: 24px 56px; align-items: start; max-width: 1240px; margin: clamp(70px, 9vw, 120px) auto 0; padding-top: 32px; border-top: 1px solid var(--border-strong); }
footer p { max-width: 46em; margin: 0; font-size: 15px; color: var(--muted); }
.brand { display: flex; align-items: center; gap: 10px; font-size: 19px; font-weight: 600; letter-spacing: -0.02em; color: var(--text-strong); }
.contact a { color: var(--accent); }
@media (max-width: 760px) {
  .patent, footer { grid-template-columns: 1fr; }
  .certificate { max-width: 240px; }
  dl div { grid-template-columns: 1fr; }
}
</style>
