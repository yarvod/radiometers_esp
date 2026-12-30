import { THEME_STORAGE_KEY } from '~/utils/themeBoot'

export type Theme = 'light' | 'dark'

const REVEAL_MS = 700

export const useTheme = () => {
  const theme = useState<Theme>('theme', () => 'light')

  const syncFromDocument = () => {
    theme.value = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  }

  const apply = (next: Theme) => {
    document.documentElement.dataset.theme = next
    theme.value = next
  }

  /** The new theme spreads as a circle from `origin`, usually the switch itself. */
  const setTheme = async (next: Theme, origin?: { x: number; y: number }) => {
    if (next === theme.value) return
    try { localStorage.setItem(THEME_STORAGE_KEY, next) } catch { /* private mode: keep it for this page only */ }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const startViewTransition = (document as any).startViewTransition?.bind(document)
    if (!startViewTransition || reducedMotion || !origin) {
      apply(next)
      return
    }

    const root = document.documentElement
    root.classList.add('theme-reveal')
    const transition = startViewTransition(async () => {
      apply(next)
      await nextTick()
    })
    try {
      await transition.ready
      const radius = Math.hypot(
        Math.max(origin.x, window.innerWidth - origin.x),
        Math.max(origin.y, window.innerHeight - origin.y),
      )
      root.animate(
        { clipPath: [`circle(0 at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
        { duration: REVEAL_MS, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
      )
      await transition.finished
    } catch { /* the browser skipped the animation; the theme is already applied */ } finally {
      root.classList.remove('theme-reveal')
    }
  }

  const toggleTheme = (origin?: { x: number; y: number }) => setTheme(theme.value === 'dark' ? 'light' : 'dark', origin)

  return { theme, setTheme, toggleTheme, syncFromDocument }
}
