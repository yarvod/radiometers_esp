<template>
  <div />
</template>

<script setup lang="ts">
// Device pages used to live at the site root; keep old bookmarks working.
definePageMeta({
  layout: false,
  middleware: (to) => navigateTo(
    { path: `/devices/${encodeURIComponent(String(to.params.legacyDeviceId))}`, query: to.query },
    { replace: true },
  ),
})
</script>
