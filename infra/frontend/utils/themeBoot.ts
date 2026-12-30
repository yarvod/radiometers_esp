export const THEME_STORAGE_KEY = 'theme'

/** Runs in <head> before the first paint, so the page never flashes the wrong theme. */
export const THEME_BOOT_SCRIPT = `(function(){var t;try{t=localStorage.getItem('${THEME_STORAGE_KEY}')}catch(e){}if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t})()`
