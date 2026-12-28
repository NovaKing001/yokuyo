/** Loop mode: how often a line comes round. */
import type { LineText, Settings, WordRange } from '@shared/types'
import { clock, plural } from './format'
import { clamp } from './geometry'
import type { LiveMark } from './karaoke'

type LoopSettings = Pick<Settings, 'loopUntil' | 'loopTimes' | 'loopMinutes'>
export interface LoopState {
  /** the round that is playing, from 1 */
  round: number
  /** seconds between the start of the first one and the start of this one */
  sec: number
  /** share of the volume the original plays at */
  share: number
  rate: number
}
const whole = (n: number) => Math.max(1, Math.round(n))

/** Whether this round was the last one. A round is never cut short. */
export function loopOver(s: LoopSettings, { round, sec }: Pick<LoopState, 'round' | 'sec'>): boolean {
  if (s.loopUntil === 'times') return round >= whole(s.loopTimes)
  return s.loopUntil === 'minutes' && sec >= whole(s.loopMinutes) * 60
}
export function loopStatus(s: LoopSettings, { round, sec }: Pick<LoopState, 'round' | 'sec'>): string {
  if (s.loopUntil === 'times') return `Round ${round} of ${Math.max(round, whole(s.loopTimes))}`
  if (s.loopUntil === 'minutes') return `Round ${round}, ${clock(Math.max(0, whole(s.loopMinutes) * 60 - sec))} left`
  return `Round ${round}`
}
export function loopLength(s: LoopSettings): string {
  return s.loopUntil === 'times' ? plural(whole(s.loopTimes), 'time') : s.loopUntil === 'minutes' ? plural(whole(s.loopMinutes), 'minute') : 'Until I stop'
}

// ───────── fading ─────────
/** Rounds until silence when there is no end to go by */
const FADE_ROUNDS = 20
/** Full volume for the first fifth, silence for the last, and evenly down in between. */
export function fadeShare(s: LoopSettings, { round, sec }: Pick<LoopState, 'round' | 'sec'>): number {
  const rounds = s.loopUntil === 'times' ? whole(s.loopTimes) : FADE_ROUNDS
  const done = s.loopUntil === 'minutes' ? sec / (whole(s.loopMinutes) * 60) : rounds > 1 ? (round - 1) / (rounds - 1) : 0
  return Math.round(clamp((0.8 - done) / 0.6, 0, 1) * 100) / 100
}

// ───────── speeding up ─────────
const SLOW = 0.7
const STEP = 0.05
export const slowStart = (full: number): number => Math.min(full, Math.max(0.5, Math.round(full * SLOW * 20) / 20))
/** `matched` is null when there is no microphone to go by: then every second round is a little faster. */
export function nextRate(now: number, full: number, matched: boolean | null, round: number): number {
  return (matched ?? round % 2 === 0) ? Math.min(full, Math.round((now + STEP) * 100) / 100) : Math.min(full, now)
}

// ───────── rounds without the graph ─────────
/** Two rounds with the graph, then one without. Watching it helps while it is there, so now and then it goes. */
export const blindRound = (s: Pick<Settings, 'loopHide'>, round: number): boolean => s.loopHide && round % 3 === 0
/** Whoever shadows is a little behind, so the voice is followed on into the silence. */
const BEHIND = 0.7
/** Time to look at the melody of a round that was said without it */
const LOOK = 3
/** Seconds of silence after a round, and when in it the melody of a blind round is shown. */
export function pauseAfter(s: Pick<Settings, 'loopHide' | 'loopPause'>, round: number, last: boolean): { sec: number; showAt: number | null } {
  const pause = clamp(s.loopPause, 0, 10)
  if (blindRound(s, round)) return { sec: Math.max(pause, BEHIND + LOOK), showAt: BEHIND }
  return { sec: Math.max(pause, last ? BEHIND : 0), showAt: null }
}
/** Seconds of silence in all rounds of a line together. */
export const pausesIn = (s: Pick<Settings, 'loopHide' | 'loopPause'>, rounds: number): number =>
  Array.from({ length: rounds }, (_, i) => pauseAfter(s, i + 1, i + 1 === rounds).sec).reduce((a, b) => a + b, 0)

type Marks = readonly (LiveMark | undefined)[]
const judged = (marks: Marks) => marks.filter((m): m is LiveMark => !!m?.final)
/** Most of the line was said, and most of that was on the melody. */
export function matches(marks: Marks): boolean {
  const all = judged(marks)
  return all.length >= Math.max(1, marks.length / 2) && all.filter((m) => m.verdict === 'on').length >= all.length * 0.7
}

// ───────── weak spots ─────────
export interface Tally { seen: number; missed: number }
export interface WeakSpot {
  /** the word around the kana, as tokens of the whole line */
  range: WordRange
  /** places of the missed kana in the whole line */
  morae: number[]
  /** share of the rounds in which the worst of them was missed */
  share: number
}
export function addMarks(tallies: Tally[], marks: Marks): void {
  marks.forEach((m, i) => {
    const t = (tallies[i] ??= { seen: 0, missed: 0 })
    if (!m?.final) return
    t.seen++
    if (m.verdict !== 'on') t.missed++
  })
}
/** Kana in the longest stretch that neighbouring weak words are joined to */
const LONGEST = 6
const kanaIn = (text: LineText, r: WordRange) => text.tokens.slice(r.from, r.to + 1).reduce((n, k) => n + k.moraCount, 0)
/** The dictionary cuts 降って into 降っ and て. Neither can be said on its own, so such pieces are put together again. */
function sayable(text: LineText, token: number): WordRange {
  const says = (i: number) => !!text.tokens[i]?.moraCount
  const open = (i: number) => /[っッ]$/.test(text.tokens[i]?.surface ?? '')
  let [from, to] = [token, token]
  if (open(to) && says(to + 1)) to++
  if (kanaIn(text, { from, to }) < 2 && says(from - 1)) from--
  while (open(from - 1) && says(from - 1)) from--
  return { from, to }
}
/** Two takes of the same line in a row differ by a few points by themselves. */
export const LUCK = 4
export function change(before: number, after: number): string {
  const d = Math.round(after) - Math.round(before)
  return Math.abs(d) < LUCK ? 'About the same' : `${Math.abs(d)} points ${d > 0 ? 'better' : 'lower'}`
}

/** The words with the kana that were missed in at least half of three or more rounds, worst first. `first`: where the tallies start in the line. */
export function weakSpots(text: LineText, tallies: readonly Tally[], first = 0): WeakSpot[] {
  const words: WeakSpot[] = []
  tallies.forEach((t, i) => {
    if (!t || t.seen < 3 || t.missed * 2 < t.seen) return
    const mora = first + i
    const token = text.tokens.findIndex((k) => k.moraCount && mora >= k.moraStart && mora < k.moraStart + k.moraCount)
    if (token < 0) return
    const range = sayable(text, token)
    const share = t.missed / t.seen
    const before = words[words.length - 1]
    if (before && range.from <= before.range.to + 1 && kanaIn(text, { from: before.range.from, to: Math.max(before.range.to, range.to) }) <= LONGEST) {
      before.range = { from: Math.min(before.range.from, range.from), to: Math.max(before.range.to, range.to) }
      before.morae.push(mora)
      before.share = Math.max(before.share, share)
    } else words.push({ range, morae: [mora], share })
  })
  return words.sort((a, b) => b.share - a.share || b.morae.length - a.morae.length).slice(0, 3)
}
