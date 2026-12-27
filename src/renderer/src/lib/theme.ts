import type { Settings } from '@shared/types'

const CSS_KEY = 'yokuyo.customCss'
const listeners = new Set<() => void>()
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null
let choice: Settings['theme'] = 'system'

export function applyTheme(theme: Settings['theme']) {
  choice = theme
  const light = theme === 'light' || (theme === 'system' && !!media?.matches)
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  listeners.forEach((l) => l())
}
media?.addEventListener('change', () => applyTheme(choice))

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
