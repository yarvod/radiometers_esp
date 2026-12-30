<template>
  <div class="auth-shell">
    <div class="auth-side">
      <header>
        <NuxtLink :to="homePath" class="brand" :aria-label="t.home"><BrandMark /><strong>astro-lab</strong></NuxtLink>
        <div class="switches"><LangToggle /><ThemeToggle /></div>
      </header>
      <main><slot /></main>
    </div>
    <div class="auth-photo" role="img" :aria-label="t.photo"></div>
  </div>
</template>

<script setup lang="ts">
const { homePath } = useLocale()
const t = useText({
  ru: { home: 'astro-lab, на главную', photo: 'Закат над заснеженным горным хребтом' },
  en: { home: 'astro-lab, home page', photo: 'Sunset over a snow-covered mountain ridge' },
})
</script>

<style scoped>
.auth-shell {
  display: grid;
  grid-template-columns: minmax(420px, 5fr) 7fr;
  min-height: 100dvh;
}
.auth-side { display: flex; flex-direction: column; padding: 24px 40px 40px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.switches { display: flex; align-items: center; gap: 12px; }
.brand { display: inline-flex; align-items: center; gap: 11px; border-radius: var(--radius-sm); color: var(--accent); }
.brand strong { font-size: 18px; letter-spacing: -0.01em; }
main { display: grid; flex: 1; align-items: center; justify-items: center; padding: 32px 0; }

/* No text over the photo. The gradient is what one sees until it loads, or without it. */
.auth-photo {
  margin: 12px 12px 12px 0;
  border-radius: var(--radius-lg);
  background:
    url('/site/login.webp') 32% 60% / cover no-repeat,
    linear-gradient(var(--accent-soft), var(--surface-3) 62%, var(--border-strong));
}

@media (max-width: 900px) {
  .auth-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
  .auth-photo { order: -1; height: clamp(120px, 24dvh, 240px); margin: 12px 12px 0; background-position: 32% 72%, 0 0; }
  .auth-side { padding: 16px 20px 32px; }
  main { align-items: start; padding: 32px 0 0; }
}
</style>
