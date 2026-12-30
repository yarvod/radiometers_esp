<template>
  <div class="base-map">
    <div ref="canvas" class="canvas" role="region" :aria-label="label"></div>
    <div v-if="failed" class="failed">
      <UiState kind="error" retry @retry="retry">{{ t.failed }}</UiState>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import type { Map as LeafletMap } from 'leaflet'
import type { Leaflet } from '~/composables/useLeafletMap'

defineProps<{ label: string }>()
const emit = defineEmits<{ ready: [L: Leaflet, map: LeafletMap] }>()

const t = useText({ ru: { failed: 'Карта не загрузилась' }, en: { failed: 'The map did not load' } })
const canvas = ref<HTMLElement | null>(null)
const { leaflet, map, failed, retry } = useLeafletMap(canvas)
watch(map, (instance) => { if (instance && leaflet.value) emit('ready', leaflet.value, instance) })
</script>

<style scoped>
/* Leaflet layers go up to z-index 1000: keep them under the menu and the page header. */
.base-map { position: relative; isolation: isolate; overflow: hidden; background: var(--surface-3); }
.canvas { position: absolute; inset: 0; font-size: 14px; line-height: 1.45; }
.canvas:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.failed { position: absolute; inset: 0; z-index: 1100; display: grid; place-content: center; padding: 16px; }

.canvas :deep(.leaflet-bar) {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow);
  overflow: hidden;
}
.canvas :deep(.leaflet-bar a) { width: 34px; height: 34px; font: 400 20px/32px var(--font); text-indent: 0; }
.canvas :deep(.leaflet-bar a.leaflet-disabled) { color: var(--muted); opacity: 0.6; }
.canvas :deep(.leaflet-bar a:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; box-shadow: none; }
.canvas :deep(.leaflet-control-attribution) { padding: 1px 7px; border-radius: 6px 0 0; font-size: 11px; }

.canvas :deep(.leaflet-popup) { margin-bottom: 14px; }
.canvas :deep(.leaflet-popup-content-wrapper) { padding: 0; border: 1px solid var(--border); border-radius: var(--radius); }
.canvas :deep(.leaflet-popup-content) { margin: 14px 16px 16px; font-size: 13px; line-height: 1.45; }
.canvas :deep(.leaflet-popup-tip) { border: 1px solid var(--border); }
.canvas :deep(a.leaflet-popup-close-button) { top: 9px; right: 9px; width: 28px; height: 28px; border-radius: var(--radius-sm); color: var(--muted); font: 400 18px/28px var(--font); }
.canvas :deep(a.leaflet-popup-close-button:hover) { background: var(--surface-3); color: var(--text-strong); }

@media (pointer: coarse) {
  .canvas :deep(.leaflet-bar a) { width: 42px; height: 42px; line-height: 40px; }
  .canvas :deep(a.leaflet-popup-close-button) { top: 4px; right: 4px; width: 38px; height: 38px; line-height: 38px; }
}
</style>
