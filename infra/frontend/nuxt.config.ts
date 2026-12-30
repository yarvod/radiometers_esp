// https://nuxt.com/docs/api/configuration/nuxt-config
import { LOCALE_BOOT_SCRIPT } from './utils/localeBoot'
import { THEME_BOOT_SCRIPT } from './utils/themeBoot'

/** Cabinet pages; each one is also served under /demo with generated data. */
const CABINET_ROUTES = ['/devices', '/stations', '/soundings-schedule', '/users']

const isCabinetRoute = (path: string) =>
  CABINET_ROUTES.some((root) => path === root || path.startsWith(`${root}/`))

export default defineNuxtConfig({
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  css: [
    '@fontsource-variable/geologica/wght.css',
    'leaflet/dist/leaflet.css',
    '~/assets/theme.css',
    '~/assets/main.css',
    '~/assets/site.css',
  ],
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Радиометр WMK-23',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
      script: [THEME_BOOT_SCRIPT, LOCALE_BOOT_SCRIPT].map((innerHTML) => ({ innerHTML, tagPosition: 'head' })),
    },
  },
  imports: {
    dirs: ['stores'],
  },
  hooks: {
    'pages:extend'(pages) {
      const demoPages = pages
        .filter((page) => isCabinetRoute(page.path))
        .map((page) => ({ ...page, name: `demo-${page.name}`, path: `/demo${page.path}` }))
      const landing = pages.find((page) => page.path === '/')!
      pages.push(...demoPages, { ...landing, name: 'index-en', path: '/en' }, { name: 'demo', path: '/demo', redirect: '/demo/devices' })
    },
  },
  routeRules: {
    // The cabinet and the demo live in the browser: MQTT, charts and maps need it.
    ...Object.fromEntries(CABINET_ROUTES.map((root) => [`${root}/**`, { ssr: false }])),
    '/demo/**': { ssr: false },
  },
  runtimeConfig: {
    // Everything under `public` is printed into every page: no credentials here.
    public: {
      mqttUrl: process.env.NUXT_PUBLIC_MQTT_URL || 'ws://localhost:9001/mqtt',
      apiBase: process.env.NUXT_PUBLIC_API_BASE || 'http://localhost:8000',
    },
  },
});
