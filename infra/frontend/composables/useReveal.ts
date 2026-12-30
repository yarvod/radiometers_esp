/** Adds `in-view` to an element once it scrolls into the window; the class drives CSS transitions. */
export const useReveal = (target: Ref<HTMLElement | null>, threshold = 0.2) => {
  const seen = ref(false)
  onMounted(() => {
    const element = target.value
    if (!element) return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      seen.value = true
      observer.disconnect()
    }, { threshold })
    observer.observe(element)
    onBeforeUnmount(() => observer.disconnect())
  })
  return seen
}

/** Tracks whether an element is on screen, to stop animations nobody sees. */
export const useOnScreen = (target: Ref<HTMLElement | null>) => {
  const visible = ref(false)
  onMounted(() => {
    if (!target.value) return
    const observer = new IntersectionObserver(([entry]) => { visible.value = entry.isIntersecting })
    observer.observe(target.value)
    onBeforeUnmount(() => observer.disconnect())
  })
  return visible
}
