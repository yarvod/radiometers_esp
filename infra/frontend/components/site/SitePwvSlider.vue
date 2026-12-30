<template>
  <input
    type="range"
    class="pwv-slider"
    :class="{ 'on-photo': onPhoto }"
    min="0"
    max="100"
    step="0.5"
    :value="position"
    :style="{ '--fill': `${position}%` }"
    :aria-valuetext="`${num(modelValue, 1)} ${t.mm}`"
    @input="onInput"
  >
</template>

<script setup lang="ts">
const props = defineProps<{ modelValue: number; onPhoto?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const { num } = useLocale()
const t = useText({ ru: { mm: 'мм' }, en: { mm: 'mm' } })

// Logarithmic: the difference between 1 and 2 mm matters more than between 21 and 22.
const MIN = 0.5
const RATIO = 60
const position = computed(() => (Math.log(props.modelValue / MIN) / Math.log(RATIO)) * 100)
const onInput = (event: Event) => {
  const value = MIN * RATIO ** (Number((event.target as HTMLInputElement).value) / 100)
  emit('update:modelValue', Math.round(value * 10) / 10)
}
</script>

<style scoped>
.pwv-slider {
  --track: var(--border-strong);
  --active: var(--accent);
  --thumb: var(--surface);
  appearance: none;
  display: block;
  width: 100%;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  box-shadow: none;
  cursor: grab;
}
.pwv-slider.on-photo { --track: rgba(255, 255, 255, 0.38); --active: #fff; --thumb: #fff; }
.pwv-slider:active { cursor: grabbing; }
.pwv-slider::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--active) var(--fill), var(--track) var(--fill)); }
.pwv-slider::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--active) var(--fill), var(--track) var(--fill)); }
/* A drop of water. */
.pwv-slider::-webkit-slider-thumb {
  appearance: none;
  width: 22px;
  height: 22px;
  margin-top: -11px;
  border: 2px solid var(--active);
  border-radius: 0 50% 50%;
  background: var(--thumb);
  box-shadow: 0 2px 8px rgba(10, 25, 45, 0.35);
  transform: rotate(45deg);
}
.pwv-slider::-moz-range-thumb { width: 18px; height: 18px; border: 2px solid var(--active); border-radius: 0 50% 50%; background: var(--thumb); transform: rotate(45deg); }
.pwv-slider:focus-visible { outline: 2px solid var(--active); outline-offset: 4px; border-radius: 8px; }
</style>
