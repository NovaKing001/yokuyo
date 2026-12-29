import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mergeSettings } from '../../src/main/settings'
import { knownColorsCss, readable, spokenColorCss } from '../../src/renderer/src/known/colors'
import { THEMES, themeFor } from '../../src/shared/themes'

const css = ['tokens', 'themes'].map((f) => readFileSync(`src/renderer/src/styles/${f}.css`, 'utf8')).join('\n')
const block = (id: string) => {
  const from = css.indexOf(`.theme-preview:where([data-theme='${id}'])`)
  if (from < 0) throw new Error(`No colors for ${id}`)
  const body = css.slice(from, css.indexOf('\n}', from))
  return { scheme: /color-scheme: (\w+)/.exec(body)![1], c: Object.fromEntries([...body.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]])) }
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const lin = (h: string) => rgb(h).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
const lum = (h: string) => { const [r, g, b] = lin(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const lab = (h: string) => {
  const [r, g, b] = lin(h)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
/** Distance in OKLab, times 100. About 2 is just visible side by side. */
const apart = (a: string, b: string) => { const q = lab(b); return 100 * Math.hypot(...lab(a).map((x, i) => x - q[i])) }
const PATTERNS = ['heiban', 'atamadaka', 'nakadaka', 'odaka']

describe('themes', () => {
  const roles = Object.keys(block('dark').c).sort()
  it.each(THEMES.map((t) => [t.id, t] as const))('%s has every color, readable and easy to tell apart', (id, t) => {
    const { scheme, c } = block(id)
    expect(scheme).toBe(t.light ? 'light' : 'dark')
    expect(c.ground).toBe(t.ground)
    expect(Object.keys(c).sort()).toEqual(roles)
    const least = (names: string[], grounds = ['ground', 'raised', 'sunken', 'stage']) => Math.min(...names.flatMap((n) => grounds.map((g) => contrast(c[n], c[g]))))
    expect(least(['text', 'muted', 'original-text', 'voice-text', 'gold-text', 'error-text'])).toBeGreaterThan(4.4)
    expect(least(PATTERNS)).toBeGreaterThan(4.1)
    expect(least(['voice'], ['stage'])).toBeGreaterThan(3)
    expect(contrast(c.voice, c['on-voice'])).toBeGreaterThan(4.4)
    expect(contrast(c.original, c['on-original'])).toBeGreaterThan(4.4)
    expect(contrast(c.solid, c['on-solid'])).toBeGreaterThan(4.4)
    const pairs = (names: string[]) => Math.min(...names.flatMap((a, i) => names.slice(0, i).map((b) => apart(c[a], c[b]))))
    expect(pairs(['original', 'voice', 'gold'])).toBeGreaterThan(12) // the graph
    expect(pairs(['voice-text', 'gold-text', 'text', 'muted'])).toBeGreaterThan(10.5) // the live marks
    expect(pairs(PATTERNS)).toBeGreaterThan(10)
    expect(Math.min(...PATTERNS.flatMap((p) => ['original-text', 'voice-text', 'gold-text'].map((r) => apart(c[p], c[r]))))).toBeGreaterThan(8.5)
  })
  it.each(THEMES.map((t) => [t.id, t] as const))('%s shows how well words are known, also as the color of the text', (id, t) => {
    const known = readFileSync('src/renderer/src/styles/known.css', 'utf8')
    const color = (n: string) => new RegExp(`--known-${n}: light-dark\\((#\\w+), (#\\w+)\\)`).exec(known)![t.light ? 1 : 2]
    const { c } = block(id)
    for (const n of ['0', '1', '2', '3', '4', '5']) for (const g of ['ground', 'raised', 'stage']) expect(contrast(color(n), c[g]), `${n} on ${g}`).toBeGreaterThan(4.5)
    // The number on a button that is filled with the color of its level, and the sign for ignored words.
    for (const n of ['0', '1', '2', '3', '4', '5']) expect(contrast(c.ground, color(n)), `on a filled ${n}`).toBeGreaterThan(4.5)
    expect(contrast(c.ground, c.muted), 'on a filled Ignored').toBeGreaterThan(4.5)
    for (const a of '01234') for (const b of '01234') if (a < b) expect(apart(color(a), color(b)), `${a} and ${b}`).toBeGreaterThan(8)
  })
  it.each(THEMES.map((t) => [t.id] as const))('%s keeps a color of your own readable, and as it is where it can', (id) => {
    const { c } = block(id)
    const grounds = [c.ground, c.raised, c.stage, c.sunken]
    for (const own of ['#000000', '#ffffff', '#ff0000', '#0000ff', '#ffff00', '#00ff88', '#808080', '#7a3fd1', c.ground]) {
      const shown = readable(own, grounds)
      for (const g of grounds) expect(contrast(shown, g), `${own} on ${g}`).toBeGreaterThanOrEqual(3)
      if (grounds.every((g) => contrast(own, g) >= 3)) expect(shown).toBe(own)
    }
  })
  it('sets the colors of your own on pages and on videos', () => {
    expect(knownColorsCss({}, ['#000000'])).toBe('')
    expect(knownColorsCss({ 2: '#00ff88' }, ['#000000'])).toBe(':root { --known-2: #00ff88; --known-video-2: #00ff88; }')
  })
  it('falls back to Yokuyo’s own colors', () => {
    expect(themeFor('system', true).id).toBe('light')
    expect(themeFor('system', false).id).toBe('dark')
    expect(themeFor('gone', true).id).toBe('dark')
    expect(mergeSettings({ theme: 'mocha' }).theme).toBe('mocha')
    expect(mergeSettings({ theme: 'gone' }).theme).toBe('system')
  })
})

it('shows the color of spoken words so that it can be read, on the page and over a video', () => {
  expect(spokenColorCss('', ['#ffffff'])).toBe('')
  expect(spokenColorCss('#ff8800', ['#000000'])).toBe(':root { --spoken: #ff8800; --spoken-video: #ff8800; }')
  const [page, video] = [...spokenColorCss('#ffee00', ['#ffffff']).matchAll(/#[\da-f]{6}/g)].map((m) => m[0])
  expect(page).not.toBe('#ffee00')
  expect(video).toBe('#ffee00')
})
