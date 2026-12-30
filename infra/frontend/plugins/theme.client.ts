export default defineNuxtPlugin(() => {
  const { syncFromDocument } = useTheme()
  // After hydration, layouts included: the server does not know the visitor's theme.
  onNuxtReady(syncFromDocument)
})
