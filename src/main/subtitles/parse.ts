import type { CueWord } from '@shared/types'
import { decodeEntities, stripTags } from './clean'

/** Straight from the file: raw text, tags and labels still in. */
export interface RawCue { start: number; end: number; text: string; words?: CueWord[] }
export interface ParsedFile {
  format: 'srt' | 'vtt' | 'ass' | 'json3'
  cues: RawCue[]
  /** a stream of timed words with no real line breaks (speech recognition) */
  automatic: boolean
}

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,:](\d{1,3}))?`
const TIMING = new RegExp(String.raw`^\s*${TIME}\s*-{1,2}>\s*${TIME}`)

const seconds = (h: string | undefined, m: string, s: string, f: string | undefined): number =>
  Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + (f ? Number(f.padEnd(3, '0')) / 1000 : 0)

function timing(line: string): { start: number; end: number } | null {
  const m = TIMING.exec(line)
  return m && { start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]) }
}

const splitLines = (text: string): string[] => text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)

export function parseSrt(text: string): RawCue[] {
  const lines = splitLines(text)
  const at: { line: number; start: number; end: number }[] = []
  lines.forEach((l, line) => {
    const t = timing(l)
    if (t) at.push({ line, ...t })
  })
  return at.map(({ line, start, end }, i) => {
    let stop = i + 1 < at.length ? at[i + 1].line : lines.length
    // drop the next cue's number, but not a spoken "3" that sits right under this cue
    if (i + 1 < at.length && /^\s*\d+\s*$/.test(lines[stop - 1] ?? '') && (stop - 1 > line + 1 || lines[stop - 2]?.trim() === '')) stop--
    return { start, end, text: lines.slice(line + 1, stop).join('\n').trim() }
  })
}

/** Word times inside a VTT payload: "今日<00:00:01.200><c>は</c>". */
function vttWords(payload: string, start: number, end: number): CueWord[] | undefined {
  const re = new RegExp(`<${TIME}>`, 'g')
  const marks = [...payload.matchAll(re)]
  if (!marks.length) return undefined
  const words: CueWord[] = []
  let from = 0
  let t = start
  const push = (raw: string, until: number): void => {
    const text = stripTags(raw).replace(/\n/g, ' ')
    if (text.trim()) words.push({ text, start: t, end: Math.max(t, until) })
  }
  for (const m of marks) {
    const next = seconds(m[1], m[2], m[3], m[4])
    push(payload.slice(from, m.index), next)
    from = m.index + m[0].length
    t = next
  }
  push(payload.slice(from), end)
  return words.length > 1 ? words : undefined
}

export function parseVtt(text: string): { cues: RawCue[]; automatic: boolean } {
  const cues: RawCue[] = []
  const lines = splitLines(text)
  for (let i = 0; i < lines.length; i++) {
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[i]) && !timing(lines[i + 1] ?? '')) {
      while (i < lines.length && lines[i].trim() !== '') i++
      continue
    }
    const t = timing(lines[i])
    if (!t) continue
    const payload: string[] = []
    while (i + 1 < lines.length && lines[i + 1] !== '' && !timing(lines[i + 1])) payload.push(lines[++i])
    const body = payload.join('\n')
    cues.push({ ...t, text: body, words: vttWords(body, t.start, t.end) })
  }
  const rolled = unroll(cues)
  return rolled ? { cues: rolled, automatic: rolled.some((c) => c.words) } : { cues, automatic: false }
}

/**
 * YouTube's automatic captions as VTT/SRT scroll: each cue repeats the previous line above the new one.
 * Returns only the new lines, or null when the file doesn't scroll.
 */
export function unroll(cues: RawCue[]): RawCue[] | null {
  const linesOf = (c: RawCue): string[] => c.text.split('\n').filter((l) => stripTags(l).trim() !== '')
  const plain = (l: string): string => stripTags(l).trim()
  if (cues.length < 3) return null
  let repeats = 0
  for (let i = 1; i < cues.length; i++) {
    const prev = linesOf(cues[i - 1]).map(plain)
    const first = linesOf(cues[i]).map(plain)[0]
    if (first && prev.length && prev.at(-1) === first && cues[i].start - cues[i - 1].end < 0.2) repeats++
  }
  if (repeats < (cues.length - 1) * 0.3) return null

  const out: RawCue[] = []
  let shown: string[] = []
  for (const c of cues) {
    const lines = linesOf(c)
    let skip = 0
    for (let n = Math.min(shown.length, lines.length); n > 0; n--) {
      if (lines.slice(0, n).every((l, k) => plain(l) === shown[shown.length - n + k])) {
        skip = n
        break
      }
    }
    const fresh = lines.slice(skip)
    shown = lines.map(plain)
    if (!fresh.length) {
      const last = out.at(-1)
      if (last && !last.words && c.start - last.end < 0.05 && c.end - c.start < 0.1) last.end = c.end
      continue
    }
    const text = fresh.join('\n')
    out.push({ start: c.start, end: c.end, text, words: vttWords(text, c.start, c.end) })
  }
  return out
}

const RUBY_STYLE = /^(rubi|ruby|furigana)/i
const SIGN_STYLE = /(^|[\s_\-.])(signs?|typeset(ting)?|ts|title|titles|eyecatch|logo|credits?|staff|note|notes)([\s_\-.\d]|$)|看板|テロップ|字幕スタッフ/i

function assTime(s: string): number | null {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?/.exec(s)
  return m && seconds(m[1], m[2], m[3], m[4])
}

function assPlain(s: string): string {
  // \p1 … \p0 is a vector drawing, not text
  return s
    .replace(/\{[^}]*\\p[1-9][^}]*\}.*?(?=\{[^}]*\\p0[^}]*\}|$)/gs, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\[nh]/g, ' ')
}

function assWords(raw: string, start: number): CueWord[] | undefined {
  const re = /\{[^}]*?\\(?:k|K|kf|ko)(\d+)[^}]*\}([^{]*(?:\{(?![^}]*\\[kK][fo]?\d)[^}]*\}[^{]*)*)/g
  const words: CueWord[] = []
  let t = start
  for (const m of raw.matchAll(re)) {
    const end = t + Number(m[1]) / 100
    const text = assPlain(m[2]).replace(/\n/g, ' ')
    if (text.trim()) words.push({ text, start: t, end })
    t = end
  }
  return words.length > 1 ? words : undefined
}

export function parseAss(text: string): RawCue[] {
  interface Event extends RawCue { style: string; placed: boolean }
  let section = ''
  let format = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text']
  const events: Event[] = []
  for (const line of splitLines(text)) {
    const head = /^\s*\[(.+?)\]\s*$/.exec(line)
    if (head) {
      section = head[1].toLowerCase()
      continue
    }
    if (section !== 'events') continue
    const kv = /^\s*(Format|Dialogue)\s*:\s?(.*)$/i.exec(line)
    if (!kv) continue
    if (kv[1].toLowerCase() === 'format') {
      format = kv[2].split(',').map((f) => f.trim().toLowerCase())
      continue
    }
    const parts = kv[2].split(',')
    // only the last column, the text, may contain commas
    const cols = [...parts.slice(0, format.length - 1), parts.slice(format.length - 1).join(',')]
    const col = (name: string): string => cols[format.indexOf(name)] ?? ''
    const start = assTime(col('start'))
    const end = assTime(col('end'))
    if (start === null || end === null || end <= start) continue
    const raw = col('text')
    const plain = assPlain(raw)
    const style = col('style').replace(/^\*/, '').trim()
    // 'fx' lines are generated copies of a karaoke line, one per syllable
    if (!plain.trim() || RUBY_STYLE.test(style) || /^fx$/i.test(col('effect').trim())) continue
    events.push({ start, end, text: plain, words: assWords(raw, start), style, placed: /\\(pos|move|i?clip|org)\b/.test(raw) })
  }
  const total = events.length
  const placed = events.filter((e) => e.placed).length
  // Captions converted from Japanese TV place every single line, so position only means "sign" when it is the exception
  let spoken = events.filter((e) => !SIGN_STYLE.test(e.style) && !(e.placed && placed < total * 0.4 && !e.words))
  if (spoken.length < total * 0.25) spoken = events
  const seen = new Set<string>()
  return spoken
    .filter((e) => {
      const key = `${e.start}|${e.end}|${e.text}` // the same line on several layers
      return !seen.has(key) && seen.add(key)
    })
    .map(({ start, end, text, words }) => ({ start, end, text, words }))
}

interface Json3 {
  events?: {
    tStartMs?: number
    dDurationMs?: number
    aAppend?: number
    segs?: { utf8?: string; tOffsetMs?: number }[]
  }[]
}

export function parseJson3(text: string): { cues: RawCue[]; automatic: boolean } {
  const events = (JSON.parse(text) as Json3).events ?? []
  let appended = 0
  let offsets = 0
  const cues: RawCue[] = []
  for (const e of events) {
    if (e.aAppend) appended++
    const segs = (e.segs ?? []).filter((s) => s.utf8)
    const body = segs.map((s) => s.utf8).join('')
    if (typeof e.tStartMs !== 'number' || !body.trim()) continue
    const start = e.tStartMs / 1000
    const end = start + (e.dDurationMs ?? 0) / 1000
    if (segs.some((s) => s.tOffsetMs)) offsets++
    const words = segs
      .filter((s) => s.utf8!.trim())
      .map((s) => ({ text: decodeEntities(s.utf8!).replace(/\n/g, ' '), start: start + (s.tOffsetMs ?? 0) / 1000, end: Number.NaN }))
    words.forEach((w, i) => (w.end = words[i + 1]?.start ?? Math.max(end, w.start)))
    cues.push({ start, end, text: body, words })
  }
  const automatic = offsets > 0 || appended > cues.length / 3
  if (!offsets) for (const c of cues) delete c.words
  return { cues, automatic }
}

export function parseSubtitles(text: string, filename = ''): ParsedFile {
  const head = text.slice(0, 4000).trimStart()
  if (/\.json3?$/i.test(filename) || head.startsWith('{')) return { format: 'json3', ...parseJson3(text) }
  if (/\.(ass|ssa)$/i.test(filename) || /^\[(script info|events|v4\+? styles)\]/im.test(head)) return { format: 'ass', cues: parseAss(text), automatic: false }
  if (/\.vtt$/i.test(filename) || head.startsWith('WEBVTT')) return { format: 'vtt', ...parseVtt(text) }
  const cues = parseSrt(text)
  return { format: 'srt', cues: unroll(cues) ?? cues, automatic: false }
}
