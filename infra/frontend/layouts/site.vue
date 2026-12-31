<template>
  <div class="site">
    <header class="site-header" :class="{ solid: scrolled }">
      <NuxtLink :to="homePath" class="brand" :aria-label="t.home">
        <BrandMark />
        <span>astro-lab</span>
      </NuxtLink>
      <nav :aria-label="t.sections">
        <a href="#instrument">{{ t.instrument }}</a>
        <a href="#cabinet">{{ t.cabinet }}</a>
        <a href="#data">{{ t.data }}</a>
        <a href="#sites">{{ t.sites }}</a>
      </nav>
      <div class="tools">
        <LangToggle />
        <ThemeToggle />
        <NuxtLink :to="token ? '/devices' : '/login'" class="login">{{ token ? t.cabinet : t.signIn }}</NuxtLink>
        <a href="#order" class="order">{{ t.order }}</a>
      </div>
    </header>
    <main><slot /></main>
    <!-- A phone has no room for the button in the header. -->
    <a href="#order" class="order-bar" :class="{ shown: offersOrder }" :tabindex="offersOrder ? undefined : -1">{{ t.orderFull }}</a>
  </div>
</template>

<script setup lang="ts">
const token = useCookie('access_token')
const { homePath } = useLocale()
const t = useText({
  ru: { home: 'astro-lab, на главную', sections: 'Разделы страницы', instrument: 'Прибор', cabinet: 'Кабинет', data: 'Данные', sites: 'В горах', signIn: 'Войти', order: 'Заказать', orderFull: 'Заказать прибор' },
  en: { home: 'astro-lab, home page', sections: 'Page sections', instrument: 'Instrument', cabinet: 'Dashboard', data: 'Data', sites: 'In the field', signIn: 'Sign in', order: 'Order', orderFull: 'Order the instrument' },
})
const scrolled = ref(false)
/** Between the first screen and the order form, which have their own buttons. */
const offersOrder = ref(false)
const onScroll = () => {
  scrolled.value = window.scrollY > 40
  const form = document.getElementById('order')
  offersOrder.value = window.scrollY > window.innerHeight && !!form && form.getBoundingClientRect().top > window.innerHeight * 0.8
}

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
.brand { display: inline-flex; align-items: center; gap: 10px; color: inherit; font-size: 19px; font-weight: 600; letter-spacing: -0.02em; white-space: nowrap; }
nav { display: flex; gap: 26px; margin-left: auto; white-space: nowrap; }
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
.login:focus-visible, .order:focus-visible, .order-bar:focus-visible { border-radius: 999px; }
.order { padding: 10px 21px; border-radius: 999px; background: #ffb27d; color: #2a1405; font-size: 15px; font-weight: 600; transition: background 0.2s ease; }
.order:hover { background: #ffc79f; }
.solid .order { background: var(--glow); color: var(--on-glow); }
.solid .order:hover { background: var(--glow-strong); }
.order-bar { display: none; }

@media (max-width: 1000px) {
  nav { display: none; }
  .tools { margin-left: auto; gap: 12px; }
}
@media (max-width: 600px) {
  .order { display: none; }
  .order-bar {
    position: fixed;
    z-index: 19;
    inset: auto 16px calc(14px + env(safe-area-inset-bottom));
    display: block;
    padding: 15px;
    border-radius: 999px;
    background: var(--glow);
    color: var(--on-glow);
    font-weight: 600;
    text-align: center;
    box-shadow: var(--shadow-soft);
    visibility: hidden;
    opacity: 0;
    transform: translateY(16px);
    transition: opacity 0.25s ease, transform 0.25s ease, visibility 0.25s;
  }
  .order-bar.shown { visibility: visible; opacity: 1; transform: none; }
}
@media (max-width: 420px) {
  .brand span { display: none; }
}
</style>
