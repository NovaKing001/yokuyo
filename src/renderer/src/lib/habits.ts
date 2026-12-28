import type { SavedMora, TakeMeta, TakeResult } from '@shared/types'
import type { LineData } from '@/studio/controller'
import { median, percentile } from './geometry'
import { originalHeights } from './wordgraph'

// ───────── what a take keeps for the report ─────────
const r2 = (v: number) => Math.round(v * 100) / 100
/** Each kana with its result, the original's height, and how long it lasted against how long it should have. */
export function savedMorae(line: LineData, result: TakeResult, rate: number): SavedMora[] {
  const heights = originalHeights(line.points, line.timings, line.heights)
  return result.morae.flatMap((m) => {
    const kana = line.kana[m.index]
    const t = line.timings[m.index]
    if (!kana) return []
    const out: SavedMora = { kana, score: m.score, deltaSt: m.deltaSt, ownSt: m.ownSt }
    const ref = heights[m.index]
    if (ref !== null && ref !== undefined) out.refSt = r2(ref)
    if (t && m.takeStart !== undefined && m.takeEnd !== undefined) { out.len = r2(m.takeEnd - m.takeStart); out.refLen = r2((t.end - t.start) / rate) }
    return [out]
  })
}
/** From near the lowest to near the highest pitch of both voices. */
export function spanOfTake(result: TakeResult): TakeMeta['span'] {
  const span = (points: TakeResult['yours']) => {
    const v = points.flatMap((p) => (p.st === null ? [] : [p.st]))
    return v.length < 12 ? NaN : r2(percentile(v, 0.95) - percentile(v, 0.05))
  }
  const yours = span(result.yours)
  const original = span(result.original)
  return Number.isFinite(yours) && Number.isFinite(original) ? { yours, original } : undefined
}

// ───────── habits ─────────
export type HabitId = 'late' | 'early' | 'small-fall' | 'high-start' | 'high-end' | 'flat' | 'short-long' | 'short-stop' | 'short-n'
export const HABIT_TEXT: Record<HabitId, { name: string; chance: [one: string, many: string]; about: string; tip: string }> = {
  late: { name: 'You peak one kana late', chance: ['peak', 'peaks'], about: 'The original is highest on one kana and falls on the next. You go on rising and fall a kana later.', tip: 'Make the kana with the peak the strongest, and let go of the pitch right after it.' },
  early: { name: 'You peak one kana early', chance: ['peak', 'peaks'], about: 'You start falling before the original has reached its highest kana.', tip: 'Hold the pitch up for one kana longer than feels natural.' },
  'small-fall': { name: 'Your fall after the peak is too small', chance: ['fall', 'falls'], about: 'The place is right, but where the original drops clearly, your voice only sinks a little.', tip: 'Exaggerate: drop as if you were starting a new, lower sentence.' },
  'high-start': { name: 'You start high where the original rises', chance: ['rising start', 'rising starts'], about: 'The original starts low and steps up on the second kana. You are already up on the first.', tip: 'Think of the first kana as a run-up: soft and low.' },
  'high-end': { name: 'Your line ends too high', chance: ['ending', 'endings'], about: 'The last kana stays up, which can sound like a question or as if more is coming.', tip: 'Let the voice sink all the way down on the last word.' },
  flat: { name: 'Your voice moves too little', chance: ['take', 'takes'], about: 'The original uses a much wider range between its lowest and highest kana than you do.', tip: 'Overdo it for a few takes. What feels like too much is often about right.' },
  'short-long': { name: 'You cut long vowels short', chance: ['long vowel', 'long vowels'], about: 'A long vowel lasts two beats. Yours is often hardly longer than one.', tip: 'Tap a finger for each kana, and give the second half of the vowel a tap of its own.' },
  'short-stop': { name: 'You hurry over small っ', chance: ['small っ', 'small っ'], about: 'っ is a silent beat of its own, as long as any other kana.', tip: 'Stop, wait for one tap, and only then say the next kana.' },
  'short-n': { name: 'You hurry over ん', chance: ['ん', 'ん'], about: 'ん is a whole beat, not the end of the kana before it.', tip: 'Hum ん for as long as you would say か.' },
}

const hira = (k: string) => k.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const VOWEL: [RegExp, RegExp][] = [
  [/[あかさたなはまやらわがざだばぱゃ]$/, /^あ$/], [/[いきしちにひみりぎじぢびぴ]$/, /^い$/], [/[うくすつぬふむゆるぐずづぶぷゅ]$/, /^う$/],
  [/[えけせてねへめれげぜでべぺ]$/, /^[えい]$/], [/[おこそとのほもよろをごぞどぼぽょ]$/, /^[おう]$/],
]
/** The second beat of a long vowel, going by the kana. Rarely wrong: 思う is one of the exceptions. */
export function isLongVowel(kana: string[], i: number): boolean {
  if (kana[i] === 'ー') return true
  return i > 0 && VOWEL.some(([before, now]) => before.test(hira(kana[i - 1])) && now.test(hira(kana[i])))
}

/** One moment of a take where a habit could have shown, and whether it did. `at`: the kana it is about. */
export interface Chance { habit: HabitId; hit: boolean; at: number }
/** A step up or down between two kana that is easy to hear. */
const STEP = 2.2
export function chances(t: Pick<TakeMeta, 'morae' | 'part' | 'span'>): Chance[] {
  const out: Chance[] = []
  const m = t.morae
  const kana = m.map((x) => x.kana)
  const ref = m.map((x) => x.refSt)
  const own = m.map((x) => (x.refSt !== undefined && x.deltaSt !== undefined ? x.refSt + x.deltaSt : undefined))
  const add = (habit: HabitId, hit: boolean, at: number) => out.push({ habit, hit, at })
  const has = (v: number | undefined): v is number => v !== undefined

  for (let i = 0; i < m.length - 1; i++) {
    const [r0, r1, o0, o1] = [ref[i], ref[i + 1], own[i], own[i + 1]]
    if (!has(r0) || !has(r1) || !has(o0) || !has(o1)) continue
    const before = i ? ref[i - 1] : undefined
    // A peak: nothing higher next to it, and the voice falls right after it.
    if (r0 - r1 >= STEP && (!has(before) || before <= r0 + 0.3)) {
      const goesOn = o1 - o0 >= 0.6
      const ownBefore = i ? own[i - 1] : undefined
      const rises = has(before) && has(ownBefore) && r0 - before >= 0.8
      // Going on up is only a late peak when the voice was on its way up to it and comes down after it. Otherwise it is another melody altogether.
      const o2 = own[i + 2]
      const late = goesOn && !(rises && ownBefore - o0 >= 0.8) && (!has(o2) || o1 - o2 >= 1)
      const early = !goesOn && rises && ownBefore - o0 >= 0.8
      add('late', late, i)
      if (rises) add('early', early, i)
      // The original often needs two kana to come all the way down.
      const next = i + 2 < m.length && has(ref[i + 2]) && has(own[i + 2]) && ref[i + 2]! < r1
      const fall = next ? r0 - ref[i + 2]! : r0 - r1
      const mine = next ? o0 - own[i + 2]! : o0 - o1
      if (!goesOn && !early && fall >= 3) add('small-fall', mine < 0.45 * fall, i)
    }
  }
  if (m.length > 2 && has(ref[0]) && has(ref[1]) && has(own[0]) && has(own[1]) && ref[1] - ref[0] >= STEP) add('high-start', own[1] - own[0] < 0.3 * (ref[1] - ref[0]) && own[0] - ref[0] > 0.8, 0)
  // Where a picked word ends says nothing about how the line does.
  const last = m.length - 1
  if (!t.part && last > 2) {
    const d = m[last].deltaSt ?? m[last - 1].deltaSt
    if (d !== undefined) add('high-end', d >= 2, m[last].deltaSt === undefined ? last - 1 : last)
  }
  if (t.span && t.span.original >= 5 && m.length >= 4) add('flat', t.span.yours < 0.55 * t.span.original, 0)

  // Against the learner's own pace, so that speaking slowly or fast is not a fault.
  const pace = m.flatMap((x) => (x.len && x.refLen ? [x.len / x.refLen] : []))
  if (pace.length >= 3) {
    const usual = median(pace)
    m.forEach((x, i) => {
      if (!x.len || !x.refLen || x.refLen < 0.05 || i === last) return
      const habit: HabitId | null = isLongVowel(kana, i) ? 'short-long' : hira(x.kana) === 'っ' ? 'short-stop' : hira(x.kana) === 'ん' ? 'short-n' : null
      if (habit) add(habit, x.len / x.refLen < 0.62 * usual, i)
    })
  }
  return out
}

// ───────── week by week ─────────
export const WEEK = 7 * 86_400_000
/** Fewer chances than this say more about luck than about you. */
export const ENOUGH = 8
export interface HabitWeek { hits: number; of: number }
export interface Habit {
  id: HabitId
  /** newest week last; a week is any seven days in a row, counted back from now */
  weeks: HabitWeek[]
  now: HabitWeek
  trend: 'better' | 'worse' | 'same' | 'unknown'
  /** newest first, one for each line */
  examples: { take: TakeMeta; at: number }[]
}
export interface HabitReport {
  /** takes of the last seven days that hold enough detail */
  takes: number
  /** what stands out this week, most frequent first */
  now: Habit[]
  /** was a habit in an earlier week and no longer is */
  gone: Habit[]
}
const share = (w: HabitWeek) => (w.of ? w.hits / w.of : 0)
const isHabit = (w: HabitWeek) => w.of >= ENOUGH && w.hits >= 3 && share(w) >= 0.25

/** Did the share really change, or could it be luck? A two-proportion test at one in ten. */
export function compare(now: HabitWeek, before: HabitWeek): Habit['trend'] {
  if (now.of < ENOUGH || before.of < ENOUGH) return 'unknown'
  const p = (now.hits + before.hits) / (now.of + before.of)
  const error = Math.sqrt(p * (1 - p) * (1 / now.of + 1 / before.of))
  if (!error) return 'same'
  const z = (share(now) - share(before)) / error
  return z <= -1.64 ? 'better' : z >= 1.64 ? 'worse' : 'same'
}

export function habitReport(takes: TakeMeta[], now = Date.now(), weeks = 8): HabitReport {
  const recent = takes.filter((t) => t.createdAt > now - weeks * WEEK && t.createdAt <= now && t.morae.some((m) => m.refSt !== undefined)).sort((a, b) => b.createdAt - a.createdAt)
  const found = new Map<HabitId, Habit>()
  for (const take of recent) {
    const w = weeks - 1 - Math.floor((now - take.createdAt) / WEEK)
    for (const c of chances(take)) {
      let h = found.get(c.habit)
      if (!h) found.set(c.habit, (h = { id: c.habit, weeks: Array.from({ length: weeks }, () => ({ hits: 0, of: 0 })), now: { hits: 0, of: 0 }, trend: 'unknown', examples: [] }))
      h.weeks[w].of++
      if (!c.hit) continue
      h.weeks[w].hits++
      if (w === weeks - 1 && h.examples.length < 3 && !h.examples.some((e) => e.take.mediaId === take.mediaId && e.take.cueId === take.cueId)) h.examples.push({ take, at: c.at })
    }
  }
  for (const h of found.values()) {
    h.now = h.weeks[weeks - 1]
    const before = h.weeks.slice(0, -1).findLast((w) => w.of >= ENOUGH)
    if (before) h.trend = compare(h.now, before)
  }
  const all = [...found.values()]
  return {
    takes: recent.filter((t) => t.createdAt > now - WEEK).length,
    now: all.filter((h) => isHabit(h.now)).sort((a, b) => share(b.now) - share(a.now)),
    gone: all.filter((h) => !isHabit(h.now) && h.trend === 'better' && h.weeks.slice(0, -1).some(isHabit)),
  }
}
