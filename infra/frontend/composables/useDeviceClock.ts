/** Instruments report every 10 seconds; after a minute of silence one counts as offline. */
const ONLINE_WINDOW_MS = 60_000
const TICK_MS = 5000

/** Clock for statuses such as "online" and "2 min ago": they must change without new messages. */
export const useDeviceClock = () => {
  const now = ref(Date.now())
  const tick = () => { now.value = Date.now() }
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(tick, TICK_MS) })
  onBeforeUnmount(() => clearInterval(timer))

  const isOnline = (heardAt: number | undefined) => !!heardAt && now.value - heardAt < ONLINE_WINDOW_MS
  return { now, tick, isOnline }
}
