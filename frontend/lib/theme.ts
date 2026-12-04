/**
 * Light and dark mode. "system" (the default) follows the device's prefers-color-scheme; "light" and "dark" are the
 * manual choice from the theme switch. The resolved theme is set as data-theme on <html> before the page paints
 * (THEME_SCRIPT in the root layout), and globals.css re-points the colour tokens under [data-theme="dark"].
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_KEY = 'truoffers_theme';
export const THEME_EVENT = 'truoffers:theme';

export function readTheme(): ThemeChoice {
  if (typeof window === 'undefined') return 'system';
  const v = localStorage.getItem(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

function resolve(choice: ThemeChoice): 'light' | 'dark' {
  if (choice !== 'system') return choice;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(choice: ThemeChoice = readTheme()) {
  const theme = resolve(choice);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function saveTheme(choice: ThemeChoice) {
  if (choice === 'system') localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, choice);
  applyTheme(choice);
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: choice }));
}

/**
 * Runs inline in <head>, before the first paint, so a dark-mode visitor never sees a white flash. Kept tiny and
 * dependency-free; it also follows the device when it switches between light and dark while the page is open.
 */
export const THEME_SCRIPT = `(function(){try{var k='${THEME_KEY}',d=document.documentElement,m=window.matchMedia('(prefers-color-scheme: dark)');function a(){var v=localStorage.getItem(k);var t=v==='light'||v==='dark'?v:(m.matches?'dark':'light');d.dataset.theme=t;d.style.colorScheme=t}a();m.addEventListener('change',a)}catch(e){}})();`;
