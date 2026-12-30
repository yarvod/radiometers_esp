<template>
  <div>
    <SiteHero />
    <SiteWindows />
    <SiteInstrument />
    <SiteRetrieval />
    <SiteSites />
    <SiteCabinet />
    <SiteCredits />
  </div>
</template>

<script setup lang="ts">
// One key for `/` and `/en`: switching the language keeps the page and its scroll position.
definePageMeta({ layout: 'site', key: 'landing', scrollToTop: false })

const t = useText({
  ru: {
    title: 'Радиометр WMK-23',
    description: 'WMK-23 — автономный радиометр Института астрономии РАН: измеряет водяной пар и прозрачность атмосферы на волнах 2 и 3 мм.',
    share: 'WMK-23: сколько воды между нами и космосом',
  },
  en: {
    title: 'WMK-23 radiometer',
    description: 'WMK-23 is an autonomous radiometer from the Institute of Astronomy of the Russian Academy of Sciences. It measures water vapour and the transparency of the atmosphere at 2 and 3 mm.',
    share: 'WMK-23: how much water lies between us and space',
  },
})
const { origin } = useRequestURL()
useHead({
  title: () => t.value.title,
  meta: [
    { name: 'description', content: () => t.value.description },
    { property: 'og:title', content: () => t.value.share },
    { property: 'og:image', content: `${origin}/site/hero-day.webp` },
  ],
  link: [
    { rel: 'alternate', hreflang: 'ru', href: `${origin}/` },
    { rel: 'alternate', hreflang: 'en', href: `${origin}/en` },
    { rel: 'alternate', hreflang: 'x-default', href: `${origin}/` },
  ],
})
</script>
