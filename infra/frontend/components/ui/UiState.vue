<template>
  <div class="ui-state" :class="kind" :role="kind === 'error' ? 'alert' : 'status'">
    <span v-if="kind === 'loading'" class="loading-spinner" aria-hidden="true"></span>
    <UiIcon v-else :name="kind === 'error' ? 'alert' : 'empty'" />
    <span class="ui-state-text"><slot /></span>
    <button v-if="retry" type="button" class="btn sm" @click="$emit('retry')">{{ t.retry }}</button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ kind: 'loading' | 'empty' | 'error'; retry?: boolean }>()
defineEmits<{ retry: [] }>()
const t = useText({ ru: { retry: 'Повторить' }, en: { retry: 'Try again' } })
</script>

<style scoped>
.ui-state {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 56px;
  padding: 12px 16px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--muted);
}
.ui-state.error { background: var(--danger-soft); color: var(--danger); }
.ui-state-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
</style>
