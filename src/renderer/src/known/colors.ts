import type { KnownColors } from '@shared/known'
import type { KnownLevel } from '@shared/types'

/** Subtitle words are large, and large text can be read from this contrast on. */
const ENOUGH = 3
type Rgb = [number, number, number]
const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const print = (c: Rgb) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
const light = (c: Rgb) => {
  const [r, g, b] = c.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string): number {
  const [x, y] = [light(parse(a)), light(parse(b))]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The chosen color, moved toward white or black only as far as it takes to read it on every one of the grounds. */
export function readable(color: string, grounds: string[]): string {
  const ok = (c: string) => grounds.every((g) => contrast(c, g) >= ENOUGH)
  if (ok(color)) return color
  const from = parse(color)
  const average = grounds.reduce((sum, g) => sum + light(parse(g)), 0) / grounds.length
  const to = average < 0.18 ? 255 : 0
  for (let step = 1; step <= 50; step++) {
    const c = print(from.map((x) => x + (to - x) * (step / 50)) as Rgb)
    if (ok(c)) return c
  }
  return print([to, to, to])
}

/** Any CSS color as #rrggbb, by letting the browser work it out. */
export function resolved(color: string): string | null {
  const probe = document.createElement('span')
  probe.style.color = color
  if (!probe.style.color) return null
  document.body.append(probe)
  const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(getComputedStyle(probe).color)
  probe.remove()
  return m && print([+m[1], +m[2], +m[3]])
}
export const pageGrounds = (): string[] => ['--ground', '--raised', '--stage', '--sunken'].flatMap((v) => resolved(`var(${v})`) ?? [])
/** What a level looks like now, on a page of the app. */
export const shownColor = (level: KnownLevel): string => resolved(`var(--known-${level})`) ?? '#888888'

/** Behind the words of a video is a picture with a dark veil. */
const VIDEO = ['#000000', '#303030']
export function knownColorsCss(own: KnownColors, grounds: string[]): string {
  const vars = Object.entries(own).map(([level, c]) => `--known-${level}: ${readable(c, grounds)}; --known-video-${level}: ${readable(c, VIDEO)};`)
  return vars.length ? `:root { ${vars.join(' ')} }` : ''
}
/** Sets the colors for the theme that is on. Your own CSS still comes after it. */
export function applyKnownColors(own: KnownColors): void {
  put('known-colors', Object.keys(own).length ? knownColorsCss(own, pageGrounds()) : '')
}
export const spokenColorCss = (color: string, grounds: string[]): string => (color ? `:root { --spoken: ${readable(color, grounds)}; --spoken-video: ${readable(color, VIDEO)}; }` : '')
/** The color of words while the original says them; '' leaves it to the theme. */
export function applySpokenColor(color: string): void { put('spoken-color', color && spokenColorCss(color, pageGrounds())) }

function put(id: string, css: string): void {
  let el = document.getElementById(id)
  if (!el) {
    el = document.createElement('style')
    el.id = id
    const custom = document.getElementById('custom-css')
    if (custom) custom.before(el); else document.head.append(el)
  }
  el.textContent = css
}
