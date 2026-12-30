<template>
  <button
    type="button"
    class="theme-toggle"
    role="switch"
    :aria-checked="theme === 'dark'"
    :aria-label="t.label"
    :title="theme === 'dark' ? t.toDay : t.toNight"
    @click="onClick"
  >
    <svg width="60" height="30" viewBox="0 0 68 34" aria-hidden="true">
      <defs>
        <linearGradient id="tt-day" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#7fb9ec" />
          <stop offset="1" stop-color="#d7eafa" />
        </linearGradient>
        <linearGradient id="tt-night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#0a1424" />
          <stop offset="1" stop-color="#34507c" />
        </linearGradient>
        <clipPath id="tt-pill"><rect width="68" height="34" rx="17" /></clipPath>
        <mask id="tt-crescent">
          <circle cx="50" cy="13" r="7" fill="#fff" />
          <circle cx="53.4" cy="10.8" r="6" fill="#000" />
        </mask>
      </defs>
      <g clip-path="url(#tt-pill)">
        <rect width="68" height="34" fill="url(#tt-day)" />
        <rect class="night" width="68" height="34" fill="url(#tt-night)" />
        <g class="stars" fill="#fff">
          <circle cx="12" cy="8" r="0.9" />
          <circle cx="21" cy="14" r="0.6" />
          <circle cx="29" cy="6" r="1" />
          <circle cx="37" cy="12" r="0.6" />
          <circle cx="8" cy="17" r="0.6" />
          <circle cx="61" cy="7" r="0.7" />
        </g>
        <g class="sun">
          <circle cx="18" cy="13" r="10" fill="#fff3d6" opacity="0.55" />
          <circle cx="18" cy="13" r="6.5" fill="#ffc163" />
        </g>
        <g class="moon"><circle cx="50" cy="13" r="7" fill="#f3f0e4" mask="url(#tt-crescent)" /></g>
        <path class="ridge far" d="M0 27 9 20l7 5 9-9 8 8 8-5 10 8 7-5 10 7v8H0Z" />
        <path class="ridge near" d="M0 31l12-6 10 5 13-7 11 7 9-4 13 5v5H0Z" />
      </g>
    </svg>
  </button>
</template>

<script setup lang="ts">
const { theme, toggleTheme } = useTheme()
const t = useText({
  ru: { label: 'Тёмная тема', toDay: 'Включить день', toNight: 'Включить ночь' },
  en: { label: 'Dark theme', toDay: 'Switch to day', toNight: 'Switch to night' },
})

const onClick = (event: MouseEvent) => {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  void toggleTheme({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
}
</script>

<style scoped>
/* The state comes from <html data-theme>, so the switch is right before hydration. */
.theme-toggle {
  flex: none;
  width: 60px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 15px;
  background: none;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35), 0 1px 4px rgba(10, 20, 36, 0.35);
  cursor: pointer;
  line-height: 0;
}
.theme-toggle:hover { transform: none; filter: none; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.6), 0 2px 8px rgba(10, 20, 36, 0.4); }
.theme-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
svg { width: 100%; height: 100%; border-radius: 15px; }

.night, .stars { opacity: 0; transition: opacity 0.7s ease; }
.sun, .moon { transition: transform 0.8s cubic-bezier(0.5, 0, 0.2, 1.2); }
.moon { transform: translate(6px, 34px); }
.ridge { transition: fill 0.7s ease; }
.ridge.far { fill: #8fa9c1; }
.ridge.near { fill: #f7fafc; }

:global([data-theme='dark'] .theme-toggle .night),
:global([data-theme='dark'] .theme-toggle .stars) { opacity: 1; }
:global([data-theme='dark'] .theme-toggle .sun) { transform: translate(-6px, 34px); }
:global([data-theme='dark'] .theme-toggle .moon) { transform: none; }
:global([data-theme='dark'] .theme-toggle .ridge.far) { fill: #1f3455; }
:global([data-theme='dark'] .theme-toggle .ridge.near) { fill: #0e1828; }

@media (prefers-reduced-motion: reduce) {
  .night, .stars, .sun, .moon, .ridge { transition: none; }
}
</style>
