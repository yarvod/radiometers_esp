<template>
  <section id="order" class="order">
    <div class="wrap">
      <h2>{{ t.title }}</h2>
      <div class="contact">
        <p>{{ t.text }}</p>
        <a class="email" href="mailto:yaromir@asc.rssi.ru">yaromir@asc.rssi.ru</a>
      </div>
    </div>
  </section>

  <footer>
    <div class="brand"><BrandMark /><span>astro-lab</span></div>
    <div class="about">
      <p>{{ t.made }}</p>
      <p>{{ t.patent }}</p>
    </div>
  </footer>
</template>

<script setup lang="ts">
const t = useText({
  ru: {
    title: 'Закажите WMK-23 для своей площадки',
    text: 'Напишите, где будет стоять прибор и что вы хотите измерять. В ответ пришлём комплектацию, цену и срок.',
    made: 'Прибор создан в Институте астрономии РАН вместе с Астрокосмическим центром ФИАН, ГАИШ МГУ и компанией «Термостатика» при поддержке гранта РНФ № 23-72-00041.',
    patent: 'Конструкция защищена патентом РФ № 2875952.',
  },
  en: {
    title: 'Order a WMK-23 for your site',
    text: 'Tell us where the instrument will stand and what you want to measure. We will reply with what is included, the price and the delivery time.',
    made: 'The instrument was created at the Institute of Astronomy of the Russian Academy of Sciences together with the Astro Space Center of the Lebedev Physical Institute, the Sternberg Astronomical Institute of Moscow State University and Termostatika, supported by Russian Science Foundation grant No. 23-72-00041.',
    patent: 'The design is protected by Russian patent No. 2875952.',
  },
})
</script>

<style scoped>
.order { padding: clamp(80px, 11vw, 160px) var(--gutter); }
.wrap { display: grid; grid-template-columns: 1.15fr 1fr; gap: 28px clamp(36px, 7vw, 110px); align-items: end; max-width: 1240px; margin: 0 auto; }
.contact p { margin: 0 0 26px; }
.email {
  display: inline-block;
  padding: 17px 30px;
  border-radius: 999px;
  background: var(--glow);
  color: var(--on-glow);
  font-size: clamp(18px, 1.7vw, 24px);
  font-weight: 600;
  letter-spacing: -0.01em;
  transition: background 0.2s ease, transform 0.2s ease;
}
.email:hover { background: var(--glow-strong); transform: translateY(-1px); }
.email:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }

footer { display: grid; grid-template-columns: auto 1fr; gap: 24px 72px; align-items: start; max-width: 1240px; margin: 0 auto; padding: 32px 0 44px; border-top: 1px solid var(--border-strong); }
footer p { max-width: 46em; margin: 0; font-size: 15px; color: var(--muted); }
footer p + p { margin-top: 8px; }
.brand { display: flex; align-items: center; gap: 10px; font-size: 19px; font-weight: 600; letter-spacing: -0.02em; color: var(--text-strong); }
@media (max-width: 1370px) { footer { margin-inline: var(--gutter); } }
@media (max-width: 860px) {
  .wrap { grid-template-columns: 1fr; }
  footer { grid-template-columns: 1fr; }
}
@media (max-width: 420px) { .email { display: block; padding-inline: 16px; text-align: center; } }
</style>
