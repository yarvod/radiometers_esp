<template>
  <div class="app-shell" :class="{ 'sidebar-collapsed': !sidebarOpen }">
    <aside id="cabinet-sidebar" ref="sidebar" class="sidebar" :class="{ open: sidebarOpen }" :inert="!sidebarOpen">
      <NuxtLink :to="cabinetPath('/devices')" class="brand">
        <BrandMark />
        <span><strong>astro-lab</strong><small>WMK-23</small></span>
      </NuxtLink>
      <nav :aria-label="t.sections">
        <NuxtLink
          v-for="section in sections"
          :key="section.path"
          :to="cabinetPath(section.path)"
          class="nav-link"
          :class="{ active: section === currentSection }"
          :aria-current="section === currentSection ? 'page' : undefined"
        >
          <UiIcon :name="section.icon" />{{ section.title }}
        </NuxtLink>
      </nav>
      <div class="sidebar-foot">
        <NuxtLink :to="homePath" class="nav-link"><UiIcon name="home" />{{ t.home }}</NuxtLink>
        <button v-if="!isDemo" type="button" class="nav-link" :disabled="signingOut" @click="signOut">
          <UiIcon name="logout" />{{ signingOut ? t.signingOut : t.signOut }}
        </button>
      </div>
    </aside>

    <div class="main" :inert="drawerOpen">
      <div v-if="isDemo" class="demo-banner" role="note">
        <span>{{ t.demoNote }}</span>
        <span class="demo-links">
          <NuxtLink :to="homePath">{{ t.leaveDemo }}</NuxtLink>
          <NuxtLink to="/login">{{ t.signIn }}</NuxtLink>
        </span>
      </div>
      <header class="app-header" :class="{ demo: isDemo }">
        <button
          ref="menuButton"
          type="button"
          class="btn ghost icon"
          aria-controls="cabinet-sidebar"
          :aria-expanded="sidebarOpen"
          :aria-label="sidebarOpen ? t.hideMenu : t.showMenu"
          @click="toggleSidebar"
        >
          <UiIcon name="menu" />
        </button>
        <div class="section-title">{{ currentSection?.title }}</div>
        <span v-if="isDemo" class="badge demo-badge">{{ t.demo }}</span>
        <LangToggle />
        <ThemeToggle />
      </header>
      <main class="content"><slot /></main>
    </div>

    <div v-if="drawerOpen" class="drawer-backdrop" @click="closeDrawer"></div>
  </div>
</template>

<script setup lang="ts">
import type { UiIconName } from '~/components/ui/UiIcon.vue'

useHead({ titleTemplate: '%s · astro-lab' })
const { homePath } = useLocale()
const t = useText({
  ru: {
    sections: 'Разделы',
    devices: 'Приборы',
    stations: 'Станции',
    profiles: 'Профили',
    users: 'Пользователи',
    home: 'На главную сайта',
    signOut: 'Выйти',
    signingOut: 'Выходим…',
    signIn: 'Войти',
    demo: 'Демо',
    demoNote: 'Демо: данные сгенерированы, команды не уходят на реальные приборы',
    leaveDemo: 'Выйти из демо',
    showMenu: 'Показать меню',
    hideMenu: 'Скрыть меню',
  },
  en: {
    sections: 'Sections',
    devices: 'Instruments',
    stations: 'Stations',
    profiles: 'Profiles',
    users: 'Users',
    home: 'Home page',
    signOut: 'Sign out',
    signingOut: 'Signing out…',
    signIn: 'Sign in',
    demo: 'Demo',
    demoNote: 'Demo: simulated data, commands do not reach real instruments',
    leaveDemo: 'Leave the demo',
    showMenu: 'Show menu',
    hideMenu: 'Hide menu',
  },
})
const sections = computed<Array<{ path: string; title: string; icon: UiIconName }>>(() => [
  { path: '/devices', title: t.value.devices, icon: 'device' },
  { path: '/stations', title: t.value.stations, icon: 'station' },
  { path: '/soundings-schedule', title: t.value.profiles, icon: 'profile' },
  { path: '/users', title: t.value.users, icon: 'users' },
])

const route = useRoute()
const { isDemo, cabinetPath, plainPath } = useCabinet()
const { apiFetch, token } = useApi()

const currentSection = computed(() => {
  const path = plainPath(route.path)
  return sections.value.find((section) => path === section.path || path.startsWith(`${section.path}/`))
})

// The cabinet is client-only (nuxt.config), so the first render already knows the width.
const mobileQuery = import.meta.client ? window.matchMedia('(max-width: 960px)') : null
const isMobile = ref(!!mobileQuery?.matches)
const sidebarOpen = ref(!isMobile.value)
const drawerOpen = computed(() => isMobile.value && sidebarOpen.value)
const sidebar = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)

const toggleSidebar = async () => {
  sidebarOpen.value = !sidebarOpen.value
  if (!drawerOpen.value) return
  await nextTick()
  const links = sidebar.value
  ;(links?.querySelector<HTMLElement>('.nav-link.active') || links?.querySelector<HTMLElement>('.nav-link'))?.focus()
}
const closeDrawer = async () => {
  if (!drawerOpen.value) return
  sidebarOpen.value = false
  await nextTick()
  menuButton.value?.focus()
}
const onViewportChange = (event: MediaQueryListEvent) => {
  isMobile.value = event.matches
  sidebarOpen.value = !event.matches
}
watch(() => route.path, () => { if (drawerOpen.value) sidebarOpen.value = false })
const onKeydown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeDrawer() }
onMounted(() => {
  mobileQuery?.addEventListener('change', onViewportChange)
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  mobileQuery?.removeEventListener('change', onViewportChange)
  window.removeEventListener('keydown', onKeydown)
})

const signingOut = ref(false)
const signOut = async () => {
  signingOut.value = true
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' })
  } catch (error) {
    // Leaving this browser must work without the server too.
    console.warn('Logout request failed', error)
  }
  token.value = null
  await nextTick()
  await navigateTo(homePath.value)
}
</script>

<style scoped>
.app-shell {
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
  min-height: 100dvh;
  transition: grid-template-columns 0.2s ease;
}
.app-shell.sidebar-collapsed { grid-template-columns: 0 minmax(0, 1fr); }

.sidebar {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: 232px;
  height: 100dvh;
  padding: 16px 12px;
  background: var(--surface);
  border-right: 1px solid var(--border);
  overflow-y: auto;
  transition: transform 0.2s ease;
}
/* Hidden after the slide, shown before it: hidden links cannot take focus. */
.sidebar-collapsed .sidebar { transform: translateX(-100%); visibility: hidden; transition: transform 0.2s ease, visibility 0s 0.2s; }

.brand { display: flex; align-items: center; gap: 11px; padding: 2px 8px; border-radius: var(--radius-sm); color: var(--accent); }
.brand strong { display: block; font-size: 17px; line-height: 1.2; letter-spacing: -0.01em; }
.brand small { display: block; color: var(--muted); font-size: 12px; line-height: 1.3; }

nav, .sidebar-foot { display: flex; flex-direction: column; gap: 2px; }
.sidebar-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--border); }
.nav-link {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 40px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  color: var(--text);
  font-size: 14px;
  font-weight: 500;
  text-align: left;
}
.nav-link .ui-icon { color: var(--muted); }
.nav-link:hover { background: var(--surface-2); }
.nav-link.active { background: var(--accent-soft); color: var(--accent-strong); }
.nav-link.active .ui-icon { color: inherit; }
.sidebar-foot .nav-link { color: var(--muted); }
.sidebar-foot .nav-link:hover { color: var(--text-strong); }

.main { display: flex; flex-direction: column; min-width: 0; }
.app-header { display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 8px 28px 8px 18px; }
.section-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-strong); font-size: 15px; font-weight: 600; }
.demo-badge { display: none; }
.content { flex: 1; min-width: 0; max-width: 1736px; width: 100%; padding: 8px 28px 48px; }

.demo-banner {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 2px 24px;
  padding: 7px 28px;
  background: var(--warn-soft);
  border-bottom: 1px solid var(--warn-border);
  color: var(--warn);
  font-size: 13px;
}
.demo-links { display: flex; gap: 18px; }
.demo-links a { color: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }

@media (max-width: 960px) {
  .app-shell, .app-shell.sidebar-collapsed { display: block; }
  .sidebar { position: fixed; inset: 0 auto 0 0; z-index: 40; width: min(82vw, 280px); }
  .sidebar.open { box-shadow: var(--shadow-soft); }
  .drawer-backdrop { position: fixed; inset: 0; z-index: 30; background: var(--backdrop); }
  .app-header { position: sticky; top: 0; z-index: 20; min-height: 56px; padding: 7px 16px 7px 8px; background: var(--bg); border-bottom: 1px solid var(--border); }
  .content { padding: 16px 16px 40px; }
  .nav-link { min-height: 44px; }
  /* The banner scrolls away here, the badge in the header stays. */
  .demo-banner { position: static; padding: 8px 16px; }
  .demo-badge { display: inline-flex; background: var(--warn-soft); border-color: var(--warn-border); color: var(--warn); }
}
/* No room for the badge, two switches and a long title; the page repeats its title right below. */
@media (max-width: 480px) {
  .app-header.demo .section-title { visibility: hidden; }
}
@media (prefers-reduced-motion: reduce) {
  .app-shell, .app-shell .sidebar { transition: none; }
}
</style>
