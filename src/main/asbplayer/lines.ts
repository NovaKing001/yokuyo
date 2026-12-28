import { cleanCueText, guessLang } from '../subtitles'

/** A subtitle as asbplayer sends it; milliseconds. */
export interface RawCue { text: string; start: number; end: number; track: number }
/** A line to practice, with what the other subtitle tracks say at the same time. Milliseconds on the video's clock. */
export interface Line { key: string; text: string; start: number; end: number; translation?: string; translationLang?: string }
export interface Audio { base64: string; extension: string; paddingStart: number; paddingEnd: number; playbackRate: number; error?: number }
export interface Card { id: string; subtitle: RawCue; url?: string; audio?: Audio; image?: { base64: string; extension: string } }

type Dict = Record<string, unknown>
const dict = (v: unknown): Dict => (typeof v === 'object' && v !== null ? (v as Dict) : {})
const num = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : or)
const clean = (v: unknown): string => cleanCueText(String(v ?? '')).slice(0, 2000)

function readCue(v: unknown): RawCue {
  const c = dict(v)
  return { text: clean(c.text), start: num(c.start), end: num(c.end), track: num(c.track) }
}
/** Nothing from outside is trusted to have the shape it should. The order is asbplayer's own, which matters in `momentFor`. */
export const readCues = (v: unknown): RawCue[] => (Array.isArray(v) ? v.slice(0, 50_000).map(readCue).filter((c) => c.end > c.start && c.start >= 0) : [])

export function readCard(v: unknown): Card | null {
  const c = dict(v)
  if (typeof c.id !== 'string' || !c.subtitle) return null
  const a = dict(c.audio)
  const i = dict(c.image)
  const rate = num(a.playbackRate, 1)
  return {
    id: c.id, subtitle: readCue(c.subtitle), ...(typeof c.url === 'string' ? { url: c.url } : {}),
    ...(c.audio ? { audio: { base64: typeof a.base64 === 'string' ? a.base64 : '', extension: /^(ogg|webm|mp3)$/.test(String(a.extension)) ? String(a.extension) : 'webm', paddingStart: Math.max(0, num(a.paddingStart)), paddingEnd: Math.max(0, num(a.paddingEnd)), playbackRate: rate >= 0.25 && rate <= 4 ? rate : 1, ...(typeof a.error === 'number' ? { error: a.error } : {}) } } : {}),
    ...(typeof i.base64 === 'string' && i.base64 && !i.animated ? { image: { base64: i.base64, extension: 'jpeg' } } : {}),
  }
}

/** The Japanese track becomes the lines; without one, the first track does. */
export function linesOf(cues: RawCue[]): { lines: Line[]; track: number | null } {
  const tracks = new Map<number, RawCue[]>()
  for (const c of cues) if (c.text) tracks.set(c.track, [...(tracks.get(c.track) ?? []), c])
  const known = [...tracks].map(([track, list]) => ({ track, list, lang: guessLang(list.slice(0, 400).map((c) => c.text)) }))
  const main = known.filter((t) => t.lang === 'ja').sort((a, b) => b.list.length - a.list.length)[0] ?? known[0]
  if (!main) return { lines: [], track: null }
  const other = known.filter((t) => t !== main && t.lang !== main.lang).sort((a, b) => Number(b.lang === 'en') - Number(a.lang === 'en'))[0]
  const others = [...(other?.list ?? [])].sort((a, b) => a.start - b.start)
  const seen = new Set<string>()
  let from = 0
  const lines = [...main.list].sort((a, b) => a.start - b.start).flatMap((c): Line[] => {
    const key = `${Math.round(c.start)}-${Math.round(c.end)}`
    if (seen.has(key)) return []
    seen.add(key)
    while (from < others.length && others[from].end <= c.start) from++
    const same: string[] = []
    for (let i = from; i < others.length && others[i].start < c.end; i++) {
      const o = others[i]
      const shared = Math.min(o.end, c.end) - Math.max(o.start, c.start)
      if (shared > 0.4 * Math.min(o.end - o.start, c.end - c.start)) same.push(o.text)
    }
    return [{ key, text: c.text, start: c.start, end: c.end, ...(same.length ? { translation: same.join('\n'), translationLang: other.lang } : {}) }]
  })
  return { lines, track: main.track }
}

/**
 * asbplayer records the line that is on screen, and when several are, the first in its list. So this looks for a moment
 * in the line at which that is the wanted one, or one that lasts at least as long.
 */
export function momentFor(cues: RawCue[], line: Line): number {
  const near = cues.filter((c) => c.start < line.end && c.end > line.start)
  const picked = (t: number): RawCue | undefined => near.find((c) => t >= c.start && t < c.end)
  const covers = (c?: RawCue): boolean => !!c && c.start <= line.start + 100 && c.end >= line.end - 100
  const length = line.end - line.start
  const tries = [line.start + Math.min(60, length / 3), ...near.map((c) => c.end + 20), ...near.map((c) => c.start + 20), (line.start + line.end) / 2]
    .filter((t) => t >= line.start && t < line.end - Math.min(40, length / 4))
  return tries.find((t) => covers(picked(t))) ?? tries[0]
}

/** Is this the line that asbplayer would record right now? */
export const isAt = (cues: RawCue[], line: Line, t: number): boolean => {
  const c = cues.find((x) => t >= x.start && t < x.end)
  return !!c && c.start <= line.start + 100 && c.end >= line.end - 100
}

/**
 * Where the line is in the recording, in seconds. A recorder needs a moment to start, so what was said can sit a little earlier
 * than the numbers say, never later.
 */
export function placeIn(line: { start: number; end: number }, card: Card, durationSec: number): { start: number; end: number } | null {
  const zero = Math.max(0, card.subtitle.start - (card.audio?.paddingStart ?? 0))
  const start = Math.max(0, (line.start - zero) / 1000 - 0.2)
  const end = Math.min(durationSec, (line.end - zero) / 1000 + 0.1)
  return end - start >= 0.2 ? { start, end } : null
}
