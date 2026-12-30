<template>
  <span class="chip device-status" :class="online ? 'online' : 'subtle'">
    <span class="dot" aria-hidden="true"></span>{{ online ? t.online : t.offline }}
  </span>
</template>

<script setup lang="ts">
defineProps<{ online: boolean }>()
const t = useText({ ru: { online: 'В сети', offline: 'Не в сети' }, en: { online: 'Online', offline: 'Offline' } })
</script>

<style scoped>
.device-status { flex: none; white-space: nowrap; }
.dot { flex: none; width: 8px; height: 8px; border: 1.5px solid currentColor; border-radius: 50%; }
.online .dot { background: currentColor; }
</style>
