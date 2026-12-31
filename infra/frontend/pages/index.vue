<template>
  <div>
    <SiteHero />
    <SiteUses />
    <SiteInstrument />
    <SiteCabinet />
    <SiteData />
    <SiteSites />
    <SiteWindows />
    <SiteRetrieval />
    <SiteOrder />
  </div>
</template>

<script setup lang="ts">
// One key for `/` and `/en`: switching the language keeps the page and its scroll position.
definePageMeta({ layout: 'site', key: 'landing', scrollToTop: false })

const t = useText({
  ru: {
    title: 'Радиометр WMK-23 для измерения прозрачности атмосферы',
    description: 'Автономный радиометр на 2 и 3 мм измеряет водяной пар и прозрачность неба над вашей площадкой. Вместе с прибором вы получаете личный кабинет, выгрузку в S3 и поток по MQTT.',
    share: 'WMK-23: прибор, который измеряет прозрачность неба',
  },
  en: {
    title: 'WMK-23 radiometer for atmospheric transparency',
    description: 'An autonomous 2 and 3 mm radiometer that measures water vapour and the transparency of the sky above your site. It comes with a web dashboard, uploads to S3 and a live MQTT stream.',
    share: 'WMK-23: the instrument that measures how transparent the sky is',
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
