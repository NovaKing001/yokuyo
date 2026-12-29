import { isThemeChoice, themeFor } from '@shared/themes'
import type { ThemeChoice } from '@shared/themes'

const CSS_KEY = 'yokuyo.customCss'
const THEME_KEY = 'yokuyo.theme'
const listeners = new Set<() => void>()
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null
let choice: ThemeChoice = 'system'
/** while a book with a theme of its own is open */
let over: ThemeChoice | null = null
const show = () => {
  document.documentElement.dataset.theme = themeFor(over ?? choice, !!media?.matches).id
  listeners.forEach((l) => l())
}

export function applyTheme(theme: ThemeChoice) {
  choice = theme
  localStorage.setItem(THEME_KEY, theme)
  show()
}
/** Another theme for as long as something is open; null goes back to the chosen one. */
export function overrideTheme(theme: ThemeChoice | null) {
  over = theme
  show()
}
media?.addEventListener('change', show)

/** The theme of last time, so that the window does not start in other colors while the settings load. */
export function applyLastTheme() {
  const last = localStorage.getItem(THEME_KEY)
  if (isThemeChoice(last)) applyTheme(last)
}

/** Fires when colours may have changed, so canvases can read their tokens again. */
export function onThemeChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

export const loadCustomCss = () => localStorage.getItem(CSS_KEY) ?? ''
export function saveCustomCss(css: string) {
  localStorage.setItem(CSS_KEY, css)
  applyCustomCss(css)
}
export function applyCustomCss(css: string) {
  let el = document.getElementById('custom-css') as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = 'custom-css'
    document.head.append(el)
  }
  // Keep it last in <head>, so it wins over styles that load later.
  document.head.append(el)
  el.textContent = css
  listeners.forEach((l) => l())
}

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
