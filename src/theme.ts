// Colour theme: the viewer picks light, dark or "system" (follow the browser's
// preference, the default), as on the map. public/theme-boot.js applies the
// same rule before the app loads, so the first paint is already right.
// The choice is kept in localStorage in this browser, nowhere else.

export type ThemeChoice = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

/** Also in public/theme-boot.js. */
const THEME_KEY = '868configurator.theme'

export function resolveTheme(choice: ThemeChoice, browserPrefersLight: boolean): Theme {
  return choice === 'system' ? (browserPrefersLight ? 'light' : 'dark') : choice
}

export function loadTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system' // storage unavailable: follow the browser
  }
}

/** "system" is the absence of a choice, so it is stored as nothing. */
export function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Storage blocked or full: the choice just lasts for this visit.
  }
}

/** Background per theme (matches --bg in styles.css): browser UI colour. */
const THEME_BG: Record<Theme, string> = { dark: '#0e1116', light: '#f6f7f9' }

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BG[theme])
}
