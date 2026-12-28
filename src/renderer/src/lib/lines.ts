import type { Cue, CueWord, LineText, MoraTiming, TakeMeta, WordRange } from '@shared/types'
import { partMorae, splitMorae } from './kana'
import { trimRange } from './words'

/** No line gets shorter than this, in seconds. */
const LEAST = 0.1
/** Of a pause between two lines, each keeps up to this much. */
const ROOM = 0.12
const CLOSING = /^[\s、。，．,.!?！？…‥・」』）)】］〉》”’ー～〜ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ々]/
const OPENING = /[「『（(【［〈《“‘]$/
const MARKS = /^[\s\p{P}\p{S}]*$/u

/** What an analysed line has to say about where its sounds are. */
export interface Sounds { text: LineText | null; timings: MoraTiming[] }
/** `char`: the cut goes before this character. `by`: how far it was moved by hand, in seconds. */
export interface Cut { char: number; by: number }

export const newId = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
/** On one row, as it is analysed too. */
export const oneRow = (text: string) => text.replace(/\s*\n\s*/g, ' ')

// ───────── joining ─────────
/** Joins line i with the one after it. */
export function mergeCues(cues: Cue[], i: number): Cue[] {
  const a = cues[i]
  const b = cues[i + 1]
  if (!a || !b) return cues
  const words = a.words && b.words ? [...a.words, ...b.words] : undefined
  const said = a.said && b.said ? [...a.said, ...b.said] : undefined
  const joined: Cue = { id: newId(), start: a.start, end: Math.max(a.end, b.end), text: `${a.text}${/[a-z0-9]$/i.test(a.text) ? ' ' : ''}${b.text}`, ...(words && { words }), ...(said && { said }) }
  return [...cues.slice(0, i), joined, ...cues.slice(i + 2)]
}

// ───────── splitting ─────────
/** Whether a line can be cut before this character: there is something to say on both sides, and marks stay with their words. */
export function canCut(text: string, char: number): boolean {
  const [a, b] = [text.slice(0, char), text.slice(char)]
  return !MARKS.test(a) && !MARKS.test(b) && !CLOSING.test(b) && !OPENING.test(a)
}
/** The nearest place from here on where a cut is possible; null when there is none before the end. */
function snap(text: string, char: number): number | null {
  for (let at = char; at < text.length; at++) if (canCut(text, at)) return at
  return null
}
/** Cuts on both sides of a stretch of the text, which makes it a line of its own. */
export function cutsAround(text: string, from: number, to: number): Cut[] {
  const at = [from, to].flatMap((c) => (c > 0 && c < text.length ? [snap(text, c)] : [])).filter((c) => c !== null)
  return [...new Set(at)].map((char) => ({ char, by: 0 }))
}
/** Where words sit in the text, in characters. */
export function charsOf(text: LineText, pick: WordRange): [number, number] {
  const range = trimRange(text, pick) ?? pick
  const until = (n: number) => text.tokens.slice(0, n).reduce((sum, t) => sum + t.surface.length, 0)
  return [until(range.from), until(range.to + 1)]
}

/** The first kana that is said from this character on; null when the text doesn't tell. */
function moraAt(line: LineText, char: number): number | null {
  let seen = 0
  for (const t of line.tokens) {
    if (t.moraCount) {
      let at = seen
      for (const { part, from, count } of partMorae(t)) {
        const len = part.text.length
        if (at + len > char) {
          const before = Math.max(0, char - at)
          const inside = part.ruby ? Math.floor((before / len) * count) : splitMorae(part.text.slice(0, before)).length
          return from + Math.min(Math.max(0, count - 1), inside)
        }
        at += len
      }
    }
    seen += t.surface.length
  }
  return null
}

/** When the line before a cut ends, and when the one after it starts. A longer pause between them belongs to neither. */
export function timeOfCut(cue: Cue, char: number, { text, timings }: Sounds): { end: number; start: number } {
  const row = oneRow(cue.text)
  if (!row.trim()) { const t = (cue.start + cue.end) / 2; return { end: t, start: t } }
  const k = text && text.tokens.reduce((n, t) => n + t.surface.length, 0) === row.length ? moraAt(text, char) : null
  const a = k ? timings[k - 1] : undefined
  const b = k ? timings[k] : undefined
  if (a && b) {
    const room = Math.min(ROOM, Math.max(0, b.start - a.end) / 2)
    return { end: Math.min(a.end, b.start) + room, start: b.start - room }
  }
  const t = cue.start + (cue.end - cue.start) * (char / row.length)
  return { end: t, start: t }
}

interface Place { char: number; end: number; start: number }
/** Shares the timed words out over the lines. One with a cut in it is cut too. */
function shareWords(words: CueWord[], row: string, places: Place[]): CueWord[][] {
  const out: CueWord[][] = [[], ...places.map(() => [])]
  const bare = (s: string) => s.replace(/\s+/g, '')
  if (words.map((w) => bare(w.text)).join('') !== bare(row)) {
    for (const w of words) out[places.filter((p) => (w.start + w.end) / 2 >= (p.end + p.start) / 2).length].push(w)
    return out
  }
  const cuts = places.map((p) => bare(row.slice(0, p.char)).length)
  let seen = 0
  for (const w of words) {
    const text = bare(w.text)
    let from = 0
    let { start } = w
    cuts.forEach((cut, i) => {
      const inside = cut - seen
      if (inside <= from || inside >= text.length) return
      const end = Math.max(start, places[i].end)
      out[i].push({ text: text.slice(from, inside), start, end })
      from = inside
      start = Math.max(end, places[i].start)
    })
    out[cuts.filter((cut) => cut <= seen + from).length].push(from ? { text: text.slice(from), start, end: Math.max(start, w.end) } : w)
    seen += text.length
  }
  return out
}

/** The lines that a line becomes when it is cut in these places. */
export function splitCue(cue: Cue, cuts: Cut[], sounds: Sounds): Cue[] {
  if (!cuts.length) return [cue]
  const sorted = [...cuts].sort((a, b) => a.char - b.char)
  const row = oneRow(cue.text)
  let from = cue.start
  const places = sorted.map(({ char, by }, i): Place => {
    const at = timeOfCut(cue, char, sounds)
    const last = cue.end - LEAST * (sorted.length - i)
    const end = Math.min(last, Math.max(from + LEAST, at.end + by))
    from = Math.min(last, Math.max(end, at.start + by))
    return { char, end, start: from }
  })
  const words = cue.words && shareWords(cue.words, row, places)
  // The synthetic voice's own reading goes along, as long as it is clear which kana are whose.
  const morae = sounds.text && cue.said?.length === sounds.text.morae.length ? sorted.map((c) => moraAt(sounds.text!, c.char)) : null
  const said = morae?.every((m) => m !== null) ? [0, ...(morae as number[]), cue.said!.length] : null
  return [0, ...sorted].map((_, i) => ({
    id: newId(), start: i ? places[i - 1].start : cue.start, end: places[i]?.end ?? cue.end,
    text: row.slice(sorted[i - 1]?.char ?? 0, sorted[i]?.char).trim(),
    ...(words?.[i].length ? { words: words[i] } : {}), ...(said ? { said: cue.said!.slice(said[i], said[i + 1]) } : {}),
  }))
}

/** A line that was joined or cut back into what it was before is that line again, with its takes and its grade. */
export function knownAgain(next: Cue[], before: Cue[], history: TakeMeta[]): Cue[] {
  const old = new Set(before.map((c) => c.id))
  const used = new Set(next.map((c) => c.id))
  return next.map((c) => {
    if (old.has(c.id)) return c
    const take = history.find((t) => !t.part && !used.has(t.cueId) && t.cueText === c.text && Math.abs(t.cueStart - c.start) < 0.15 && Math.abs(t.cueEnd - c.end) < 0.15)
    if (!take) return c
    used.add(take.cueId)
    return { ...c, id: take.cueId }
  })
}
