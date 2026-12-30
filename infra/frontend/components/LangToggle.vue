<template>
  <button
    type="button"
    class="lang-toggle"
    :aria-label="t.label"
    :title="t.label"
    @click="setLocale(locale === 'ru' ? 'en' : 'ru')"
  >
    <span class="drop" aria-hidden="true" />
    <span class="ru" aria-hidden="true">RU</span>
    <span class="en" aria-hidden="true">EN</span>
  </button>
</template>

<script setup lang="ts">
const { locale, setLocale } = useLocale()
// Each language invites to the other one in the words its readers understand.
const t = useText({ ru: { label: 'Switch to English' }, en: { label: 'Переключить на русский' } })
</script>

<style scoped>
/* Like the theme switch, it reads the state from <html>, so it is right before hydration. */
.lang-toggle {
  position: relative;
  flex: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  width: 60px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 15px;
  background: rgba(120, 150, 185, 0.2);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35), 0 1px 4px rgba(10, 20, 36, 0.35);
  color: inherit;
  font: 600 12px/1 var(--font);
  letter-spacing: 0.02em;
  cursor: pointer;
}
.lang-toggle:hover { transform: none; filter: none; background: rgba(120, 150, 185, 0.32); box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.6), 0 2px 8px rgba(10, 20, 36, 0.4); }
.lang-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }

/* A drop of water: the leading edge runs ahead, the trailing one catches up. */
.drop {
  position: absolute;
  inset: 2px 31px 2px 2px;
  border-radius: 13px;
  background: radial-gradient(circle at 32% 24%, #ffffff 0 7%, transparent 20%), linear-gradient(160deg, #a9d6f8, #3f8bd4 70%, #2c6fb4);
  box-shadow: inset 0 -3px 5px rgba(10, 45, 90, 0.35), 0 1px 3px rgba(10, 20, 36, 0.4);
  transition: left 0.28s cubic-bezier(0.3, 0, 0.2, 1), right 0.62s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.ru, .en { position: relative; text-align: center; transition: color 0.3s ease, opacity 0.3s ease; }
.ru { color: #fff; }
.en { opacity: 0.72; }
:global(html[lang='en'] .lang-toggle .drop) {
  left: 31px;
  right: 2px;
  transition: right 0.28s cubic-bezier(0.3, 0, 0.2, 1), left 0.62s cubic-bezier(0.3, 1.5, 0.5, 1);
}
:global(html[lang='en'] .lang-toggle .ru) { color: inherit; opacity: 0.72; }
:global(html[lang='en'] .lang-toggle .en) { color: #fff; opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .drop, .ru, .en { transition: none !important; }
}
</style>
