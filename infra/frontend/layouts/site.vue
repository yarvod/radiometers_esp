<template>
  <div class="site">
    <header class="site-header" :class="{ solid: scrolled }">
      <NuxtLink :to="homePath" class="brand" :aria-label="t.home">
        <BrandMark />
        <span>astro-lab</span>
      </NuxtLink>
      <nav :aria-label="t.sections">
        <a href="#windows">{{ t.atmosphere }}</a>
        <a href="#instrument">{{ t.instrument }}</a>
        <a href="#sites">{{ t.sites }}</a>
        <a href="#cabinet">{{ t.cabinet }}</a>
      </nav>
      <div class="tools">
        <LangToggle />
        <ThemeToggle />
        <NuxtLink :to="token ? '/devices' : '/login'" class="login">{{ token ? t.cabinet : t.signIn }}</NuxtLink>
      </div>
    </header>
    <main><slot /></main>
  </div>
</template>

<script setup lang="ts">
const token = useCookie('access_token')
const { homePath } = useLocale()
const t = useText({
  ru: { home: 'astro-lab, на главную', sections: 'Разделы страницы', atmosphere: 'Атмосфера', instrument: 'Прибор', sites: 'Наблюдения', cabinet: 'Кабинет', signIn: 'Войти' },
  en: { home: 'astro-lab, home page', sections: 'Page sections', atmosphere: 'Atmosphere', instrument: 'Instrument', sites: 'Sites', cabinet: 'Dashboard', signIn: 'Sign in' },
})
const scrolled = ref(false)
const onScroll = () => { scrolled.value = window.scrollY > 40 }

onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll))
</script>

<style scoped>
.site { min-height: 100vh; background: var(--bg); color: var(--text); font-family: var(--font); overflow-x: clip; }
.site-header {
  position: fixed;
  inset: 0 0 auto;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 32px;
  padding: 16px clamp(16px, 4vw, 56px);
  color: #fff;
  transition: background 0.3s ease, color 0.3s ease, box-shadow 0.3s ease, padding 0.3s ease;
}
.site-header.solid {
  padding-block: 10px;
  background: color-mix(in srgb, var(--surface) 90%, transparent);
  backdrop-filter: blur(14px);
  color: var(--text-strong);
  box-shadow: 0 1px 0 var(--border);
}
.brand { display: inline-flex; align-items: center; gap: 10px; color: inherit; font-size: 19px; font-weight: 600; letter-spacing: -0.02em; }
nav { display: flex; gap: 26px; margin-left: auto; }
nav a { color: inherit; font-size: 15px; opacity: 0.86; }
nav a:hover { opacity: 1; text-decoration: underline; text-underline-offset: 6px; }
.tools { display: flex; align-items: center; gap: 16px; }
.login {
  padding: 9px 20px;
  border: 1px solid currentColor;
  border-radius: 999px;
  color: inherit;
  font-size: 15px;
  font-weight: 500;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.login:hover { background: #fff; border-color: #fff; color: #0f1f33; }
.solid .login:hover { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
a:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; border-radius: 6px; }
.login:focus-visible { border-radius: 999px; }

@media (max-width: 860px) {
  nav { display: none; }
  .tools { margin-left: auto; gap: 12px; }
}
@media (max-width: 420px) {
  .brand span { display: none; }
}
</style>
