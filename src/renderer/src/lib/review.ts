import type { Cue, LineText, ReviewEntry, TakeMeta, WordRange } from '@shared/types'
import { dayKey, daysBack } from '@/progress/stats'
import { writtenMorae } from './kana'
import { wordPatterns } from './patterns'

// ───────── which words are weak ─────────
export interface Word {
  /** surface and reading: the same word in another line is the same card */
  card: string
  surface: string
  reading: string
  /** the newest take it was said in, which is where it is practised */
  take: TakeMeta
  /** the word in that line, counted in tokens of the whole line */
  range: WordRange
  /** 0..100 over the last few times, the newest counting most */
  score: number
  /** what went wrong with the pitch the last time, in one phrase */
  slip?: string
}
/** Endings and particles are said with the word before them; on their own they are no card. */
const LOOSE = /^(助詞|助動詞|記号|フィラー|補助記号)/
export const cardOf = (surface: string, reading: string) => `${surface}|${reading}`

/** The words of a take with their own scores; [] when the text was read differently at the time. */
export function wordsInTake(take: TakeMeta, text: LineText): Word[] {
  const kana = writtenMorae(text)
  const { morae } = take
  if (morae.length !== kana.length || morae.some((m, i) => m.kana !== kana[i])) return []
  const first = take.part?.from ?? 0
  if (take.part && text.tokens.length !== take.part.to - take.part.from + 1) return []
  // 食べています is one word here, as it is on the stage; what has no pattern stands alone.
  const words: { from: number; to: number }[] = wordPatterns(text)
  const taken = (i: number) => words.some((w) => i >= w.from && i <= w.to)
  const rest = text.tokens.flatMap((t, i) => (t.moraCount && !LOOSE.test(t.pos) && !taken(i) ? [{ from: i, to: i }] : []))
  return [...words, ...rest].flatMap(({ from, to }) => {
    const tokens = text.tokens.slice(from, to + 1)
    const [surface, reading] = [tokens.map((t) => t.surface).join(''), tokens.map((t) => t.reading).join('')]
    const start = tokens[0].moraStart
    const own = morae.slice(start, start + tokens.reduce((n, t) => n + t.moraCount, 0))
    if (!reading) return []
    const graded = own.flatMap((m) => (m.score === undefined ? [] : [m.score]))
    if (graded.length < own.length / 2) return []
    const mean = graded.reduce((a, b) => a + b, 0) / graded.length
    // One kana that is far off is what makes a word sound wrong, so it counts extra.
    const score = 0.6 * mean + 0.4 * Math.min(...graded)
    return [{ card: cardOf(surface, reading), surface, reading, take, range: { from: first + from, to: first + to }, score, slip: slipOf(own) }]
  })
}
function slipOf(own: TakeMeta['morae']): string | undefined {
  const worst = own.reduce((a, b) => (Math.abs(b.deltaSt ?? 0) > Math.abs(a.deltaSt ?? 0) ? b : a))
  if (!worst.deltaSt || Math.abs(worst.deltaSt) < 1.5) return undefined
  return `${worst.kana} was ${Math.abs(worst.deltaSt).toFixed(1)} semitones too ${worst.deltaSt > 0 ? 'high' : 'low'}`
}

/** Every word ever said, by card. `texts`: the analysed text of each take's own line or words. */
export function allWords(takes: TakeMeta[], texts: Map<string, LineText | null>): Map<string, Word> {
  const seen = new Map<string, ReturnType<typeof wordsInTake>>()
  for (const take of [...takes].sort((a, b) => b.createdAt - a.createdAt)) {
    const text = texts.get(take.cueText)
    if (!text) continue
    for (const w of wordsInTake(take, text)) {
      const list = seen.get(w.card)
      if (list) list.push(w)
      else seen.set(w.card, [w])
    }
  }
  return new Map([...seen].map(([card, list]) => {
    const last = list.slice(0, 4)
    const weight = last.map((_, i) => 0.6 ** i)
    const score = last.reduce((a, w, i) => a + w.score * weight[i], 0) / weight.reduce((a, b) => a + b, 0)
    return [card, { ...list[0], score }]
  }))
}

// ───────── when a word comes back ─────────
/** Days until a word comes back, for each time in a row that it went well. */
export const STEPS = [1, 3, 7, 16, 35]
export const PASS = 80
export const LAPSE = 65
export interface Standing {
  /** how often it went well in a row; the last step passed means that it is learned */
  step: number
  /** midnight of the day it is due */
  due: number
  last: number
  score: number
  dropped: boolean
}
/** Follows from the answers alone, so nothing can get out of step. Only the first answer of a day counts. */
export function standings(log: ReviewEntry[]): Map<string, Standing> {
  const out = new Map<string, Standing>()
  for (const e of [...log].sort((a, b) => a.at - b.at)) {
    const s = out.get(e.card)
    if (e.drop) { out.set(e.card, { step: 0, due: Infinity, last: e.at, score: s?.score ?? 0, dropped: true }); continue }
    if (e.score === undefined || (s && dayKey(s.last) === dayKey(e.at))) continue
    const step = e.score >= PASS ? (s?.step ?? 0) + 1 : e.score >= LAPSE ? s?.step ?? 0 : 0
    // Learned words stay away for good, unless they turn weak again in ordinary practice.
    const wait = step > STEPS.length ? Infinity : STEPS[Math.max(0, step - 1)]
    out.set(e.card, { step, due: wait === Infinity ? Infinity : daysBack(e.at, -wait), last: e.at, score: e.score, dropped: false })
  }
  return out
}

/** Below this a word is worth a card. */
export const WEAK = 72
export const NEW_A_DAY = 5
export const MOST = 20
export interface Due { word: Word; standing?: Standing }
/** What to practise today: the words that are due, then a few new weak ones. */
export function today(words: Map<string, Word>, log: ReviewEntry[], now = Date.now()): Due[] {
  const known = standings(log)
  const start = daysBack(now, 0)
  const due: Due[] = []
  const fresh: Due[] = []
  for (const word of words.values()) {
    const s = known.get(word.card)
    if (s?.dropped) continue
    // A learned word starts again when it went wrong after its last review.
    const again = s && s.due === Infinity && word.score < WEAK && word.take.createdAt > s.last
    if (!s || again) { if (word.score < WEAK) fresh.push({ word }) } else if (s.due <= start) due.push({ word, standing: s })
  }
  const first = new Map<string, number>()
  for (const e of log) first.set(e.card, Math.min(first.get(e.card) ?? Infinity, e.at))
  const begun = [...first.values()].filter((at) => at >= start).length
  due.sort((a, b) => a.standing!.due - b.standing!.due || a.word.score - b.word.score)
  fresh.sort((a, b) => a.word.score - b.word.score)
  return [...due, ...fresh.slice(0, Math.max(0, NEW_A_DAY - begun))].slice(0, MOST)
}
/** The next midnight on which something is due. */
export function nextDue(words: Map<string, Word>, log: ReviewEntry[], now = Date.now()): number | null {
  const start = daysBack(now, 0)
  const later = [...standings(log)].flatMap(([card, s]) => (words.has(card) && Number.isFinite(s.due) && s.due > start ? [s.due] : []))
  return later.length ? Math.min(...later) : null
}
/** "tomorrow", "in 3 days" */
export function inDays(at: number, now = Date.now()): string {
  const n = Math.round((at - daysBack(now, 0)) / 86_400_000)
  return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
}

/** Finds the line of a word again after the subtitles were edited; -1 when it is gone. */
export function lineOf(word: Word, cues: Cue[]): number {
  const { take } = word
  const same = (c: Cue) => (take.part ? c.text.replace(/\s+/g, '').includes(take.cueText.replace(/\s+/g, '')) : c.text === take.cueText)
  const byId = cues.findIndex((c) => c.id === take.cueId && same(c))
  return byId >= 0 ? byId : cues.findIndex((c) => same(c) && Math.abs(c.start - take.cueStart) < 30)
}
