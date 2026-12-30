<template>
  <dialog ref="dialog" class="modal" :style="{ '--modal-width': width }" :aria-label="title" @cancel.prevent="$emit('close')" @close="onNativeClose" @mousedown.self="$emit('close')">
    <div class="modal-body">
      <div class="modal-head">
        <div>
          <h3>{{ title }}</h3>
          <p v-if="$slots.subtitle" class="muted"><slot name="subtitle" /></p>
        </div>
        <button type="button" class="btn ghost icon" :aria-label="t.close" :title="t.close" :disabled="locked" @click="$emit('close')"><UiIcon name="close" /></button>
      </div>
      <slot />
    </div>
  </dialog>
</template>

<script setup lang="ts">
/** Mount with `v-if`: the parent decides whether a request to close is accepted. */
withDefaults(defineProps<{ title: string; width?: string; locked?: boolean }>(), { width: '460px' })
const emit = defineEmits<{ close: [] }>()
const t = useText({ ru: { close: 'Закрыть' }, en: { close: 'Close' } })

const dialog = ref<HTMLDialogElement | null>(null)

// A second Escape closes a dialog even when `cancel` is prevented.
const onNativeClose = async () => {
  emit('close')
  await nextTick()
  if (dialog.value?.isConnected && !dialog.value.open) dialog.value.showModal()
}

onMounted(() => dialog.value?.showModal())
</script>
