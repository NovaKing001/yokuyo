import type { DrawnLine, SignsWanted } from '@shared/types'
import { assEvents, assLines, assStyles, type AssEvent } from '../subtitles/ass'

/** A font inside the script itself, written as text. */
export interface PackedFont { name: string; bytes: Uint8Array }

const wantedOf = (events: AssEvent[], want: SignsWanted): AssEvent[] => events.filter((e) => e.role === 'sign' || (want === 'all' && e.role === 'song'))

export function countSigns(text: string): { signs: number; songs: number } {
  const events = assEvents(text)
  return { signs: events.filter((e) => e.role === 'sign').length, songs: events.filter((e) => e.role === 'song').length }
}

const fontKey = (name: string): string => name.replace(/^@/, '').trim().toLowerCase()
const FN = /\\fn([^\\}]*)/g

/** The fonts that the drawn lines ask for, by their names in small letters; true when one is wanted in bold. */
export function fontsUsed(text: string, want: SignsWanted): Map<string, { name: string; bold: boolean }> {
  const styles = assStyles(text)
  const byName = new Map(styles.map((s) => [s.name.toLowerCase(), s]))
  const out = new Map<string, { name: string; bold: boolean }>()
  const add = (name: string, bold: boolean): void => {
    const key = fontKey(name)
    if (key) out.set(key, { name: name.replace(/^@/, '').trim(), bold: bold || !!out.get(key)?.bold })
  }
  for (const e of wantedOf(assEvents(text), want)) {
    const bold = /\\b(1|[6-9]00)/.test(e.raw)
    for (const name of [e.style, ...[...e.raw.matchAll(/\\r([^\\}]+)/g)].map((m) => m[1].trim())]) {
      // libass takes the style "Default", or the first one, for a name that isn't there
      const style = byName.get(name.toLowerCase()) ?? byName.get('default') ?? styles[0]
      if (style) add(style.font, style.bold || bold)
    }
    for (const m of e.raw.matchAll(FN)) add(m[1], bold)
  }
  return out
}

/** The script with nothing but the lines to draw. `rename` gives fonts that aren't there another name. */
export function drawnScript(text: string, want: SignsWanted, rename: Map<string, string>): { ass: string; lines: DrawnLine[] } {
  const lines = assLines(text)
  const events = wantedOf(assEvents(text), want)
  const keep = new Set(events.map((e) => e.line))
  const styleFonts = new Map(assStyles(text).map((s) => [s.line, s.font]))
  const other = (name: string): string => {
    const to = rename.get(fontKey(name))
    return to === undefined ? name : `${name.trim().startsWith('@') ? '@' : ''}${to}`
  }
  const out: string[] = []
  let section = ''
  lines.forEach((l, i) => {
    const head = /^\s*\[(.+?)\]\s*$/.exec(l)
    if (head) section = head[1].toLowerCase()
    if (section === 'fonts' || section === 'graphics' || /^aegisub/.test(section)) return
    if (/^\s*(Comment|Picture|Sound|Movie|Command)\s*:/i.test(l) && section === 'events') return
    if (/^\s*Dialogue\s*:/i.test(l)) {
      if (keep.has(i)) out.push(rename.size ? l.replace(FN, (_all, name: string) => `\\fn${other(name)}`) : l)
      return
    }
    const font = styleFonts.get(i)
    // the name of the font is the second column in every version of the format
    out.push(font !== undefined && rename.has(fontKey(font)) ? l.replace(/^(\s*Style\s*:[^,]*,)[^,]*/i, (_all, before: string) => before + other(font)) : l)
  })
  return { ass: out.join('\n'), lines: together(events) }
}

/** A sign that moves has a line for every frame. For telling what is on the screen, one is enough. */
function together(events: AssEvent[]): DrawnLine[] {
  const open = new Map<string, DrawnLine>()
  const out: DrawnLine[] = []
  for (const e of [...events].sort((a, b) => a.start - b.start)) {
    const text = e.text.trim()
    if (!text) continue
    const key = `${e.role}|${text}`
    const last = open.get(key)
    if (last && e.start - last.end < 0.1) {
      last.end = Math.max(last.end, e.end)
      continue
    }
    const line: DrawnLine = { start: e.start, end: e.end, text, ...(e.role === 'song' ? { song: true } : {}) }
    open.set(key, line)
    out.push(line)
  }
  return out
}

/** Fonts in the [Fonts] section: four letters for three bytes, each letter 33 more than its six bits. */
export function packedFonts(text: string): PackedFont[] {
  if (!/^\s*\[fonts\]/im.test(text)) return []
  const out: PackedFont[] = []
  let inside = false
  let name = ''
  let body: string[] = []
  const finish = (): void => {
    const s = body.join('')
    if (name && s) {
      const bytes = new Uint8Array(Math.floor((s.length * 3) / 4))
      for (let i = 0, at = 0; i < s.length; i += 4) {
        const v = [0, 1, 2, 3].map((k) => (i + k < s.length ? (s.charCodeAt(i + k) - 33) & 63 : 0))
        const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3]
        for (const b of [n >> 16, n >> 8, n]) if (at < bytes.length) bytes[at++] = b & 255
      }
      out.push({ name, bytes })
    }
    name = ''
    body = []
  }
  for (const l of assLines(text)) {
    if (/^\s*\[(fonts|graphics|events|script info|v4\+?\+? styles|aegisub .*)\]\s*$/i.test(l)) {
      finish()
      inside = /^\s*\[fonts\]/i.test(l)
      continue
    }
    if (!inside) continue
    const f = /^fontname:\s*(.+)$/i.exec(l)
    if (f) {
      finish()
      name = f[1].trim()
    } else if (l.trim()) body.push(l.trimEnd())
  }
  finish()
  return out
}
