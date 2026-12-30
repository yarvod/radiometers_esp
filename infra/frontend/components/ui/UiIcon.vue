<template>
  <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path :d="PATHS[name]" /></svg>
</template>

<script lang="ts">
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  // A horn antenna looking at the zenith.
  device: 'M6 4h12l-3.2 9H9.2ZM8 13h8v4H8ZM12 17v3M7 20h10',
  // A weather balloon with a sonde.
  station: 'M12 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM12 14.5V18M9.8 18h4.4v3H9.8Z',
  profile: 'M5 4v16h15M9 16.5c.4-3.6 4-3.2 4.6-6.4.4-2.4 2.6-2.4 3-5.1',
  users: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.8 19.5c.5-3.2 3-5 6.2-5s5.7 1.8 6.2 5M15.5 4.9a3.5 3.5 0 0 1 0 6.2M18 15c1.8.7 2.9 2.3 3.2 4.5',
  home: 'M4 11.5 12 5l8 6.5M6 10v9.5h12V10M10 19.5V14h4v5.5',
  logout: 'M14 5H6v14h8M11 12h10M17.5 8.5 21 12l-3.5 3.5',
  back: 'M20 12H4M10 6l-6 6 6 6',
  left: 'm14.5 6-6 6 6 6',
  right: 'm9.5 6 6 6-6 6',
  down: 'm6 9.5 6 6 6-6',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 20 20',
  refresh: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  map: 'M9 5 3.5 7v12L9 17l6 2 5.5-2V5L15 7ZM9 5v12M15 7v12',
  download: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z',
  eyeOff: 'M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.1 3.8M6.2 7.7A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.2-1M10 10a2.8 2.8 0 0 0 4 4',
  alert: 'M12 8v5M12 16.2v.1M10.4 4.4 2.9 17.5A1.9 1.9 0 0 0 4.5 20.3h15a1.9 1.9 0 0 0 1.6-2.8L13.6 4.4a1.9 1.9 0 0 0-3.2 0Z',
  empty: 'M4 13.5 6.5 5h11L20 13.5V19H4ZM4 13.5h4.5l1.2 2.5h4.6l1.2-2.5H20',
} as const

export type UiIconName = keyof typeof PATHS
</script>

<script setup lang="ts">
defineProps<{ name: UiIconName }>()
</script>

<style scoped>
.ui-icon {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
