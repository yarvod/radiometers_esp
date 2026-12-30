import { LANDING_PATHS, LOCALE_COOKIE } from './locale'

/**
 * Runs in <head>. Cabinet pages come from the server without content and always in Russian;
 * the remembered language is set before the first paint, so that the switch does not jump.
 */
export const LOCALE_BOOT_SCRIPT = `(function(){var m=document.cookie.match(/(?:^|; )${LOCALE_COOKIE}=(ru|en)(?:;|$)/);if(m&&${JSON.stringify(Object.values(LANDING_PATHS))}.indexOf(location.pathname)<0)document.documentElement.lang=m[1]})()`
