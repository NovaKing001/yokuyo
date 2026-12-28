import type { LessonAnswer, PairKind } from '@shared/types'
import { patternOf, type PatternId } from './patterns'
export { extraKana } from '@engine/core/pairs'
import { heardFall } from '@engine/core/accent'

/** What public/lessons/lessons.json holds. */
export interface Clip {
  id: string
  file: string
  word: string
  kana: string[]
  /** 0 = stays up, n = falls after mora n */
  accent: number
  meaning: string
  /** the last mora is the particle が */
  particle?: boolean
  source: 'kanjialive' | 'wanikani' | 'nemo'
  /** brings every recording to the same loudness */
  gain: number
  times: [number, number][]
  /** seconds between the points of the curve, which starts at 0 */
  hop: number
  /** the measured melody in semitones */
  curve: (number | null)[]
}
type Pair = [string[], string[]]
/** What the speaking exercise needs to know of a sound pair: what tells its words apart, and the middle between recordings of both (see engine/core/pairs.ts). */
export interface Drill { kind: PairKind; mid: number[] }
export interface Lesson { id: string; pairs?: Pair[]; clips?: string[]; /** for sound pairs, one for each of `pairs`, whose second word is the longer one */ drills?: Drill[] }
export interface LessonBook { clips: Map<string, Clip>; lessons: Lesson[] }

export const LESSON_TEXT: Record<string, { title: string; about: string }> = {
  pairs: { title: 'Same kana, different word', about: 'Rain or candy? Two words that only the pitch tells apart.' },
  two: { title: 'Two kana', about: 'Does the voice start high and fall, or start low and rise?' },
  three: { title: 'Three kana', about: 'Three melodies: it falls early, falls late, or stays up.' },
  four: { title: 'Four kana', about: 'Four melodies in longer words.' },
  particle: { title: 'What happens on が', about: 'Some words sound the same until a particle follows. Listen for whether が stays up.' },
  long: { title: 'Long vowels', about: 'とる or とおる? A long vowel lasts a whole beat more.' },
  stop: { title: 'Small っ', about: 'おと or おっと? っ is a beat of silence.' },
  n: { title: 'ん', about: 'かじ or かんじ? ん is a beat of its own.' },
  everyday: { title: 'Everyday words', about: 'おばさん or おばあさん? Common words with all three.' },
  'more-pairs': { title: 'More word pairs', about: 'Another set of words that only the pitch tells apart.' },
}
export const SOURCE_TEXT: Record<Clip['source'], string> = {
  kanjialive: 'Real recording from Kanji alive', wanikani: 'Real recording from WaniKani', nemo: 'Synthetic voice, VOICEVOX Nemo',
}
export const isReal = (c: Clip): boolean => c.source !== 'nemo'

export function parseBook(json: { clips: Record<string, Omit<Clip, 'id'>>; lessons: Lesson[] }): LessonBook {
  return { clips: new Map(Object.entries(json.clips).map(([id, c]) => [id, { ...c, id }])), lessons: json.lessons }
}
export const lessonClips = (l: Lesson): string[] => [...new Set([...(l.pairs ?? []).flat(2), ...(l.clips ?? [])])]

/** Its Japanese name depends on the word alone, so が doesn't count. */
export const accentPattern = (accent: number, kana: string[], particle?: boolean): PatternId => patternOf(accent, kana.length - (particle ? 1 : 0))
export const clipPattern = (c: Clip): PatternId => accentPattern(c.accent, c.kana, c.particle)

/** Is mora i of n high? */
export const isHigh = (accent: number, i: number): boolean => (accent === 1 ? i === 0 : i > 0 && (accent === 0 || i < accent))

export function patternName(accent: number, kana: string[], particle?: boolean): string {
  if (!accent) return particle ? 'Stays up on が' : 'Rises and stays up'
  if (particle && accent === kana.length - 1) return 'Falls on が'
  return accent === kana.length ? 'Rises at the end' : `Falls after ${kana[accent - 1]}`
}

export const SOUND_NAME: Record<PairKind, [short: string, long: string]> = {
  long: ['Short vowel', 'Long vowel'], stop: ['Without っ', 'With っ'], n: ['Without ん', 'With ん'],
}
/** Answers of the speaking exercise are kept apart from those of the listening one. */
export const sayId = (lesson: string) => `${lesson}:say`

export interface Choice { accent: number; /** for sound pairs, where the kana are what differs */ kana?: string[]; name?: string; /** the word, where it is what tells the choices apart */ word?: string; meaning?: string; /** recordings to compare with */ clips: string[] }
export interface Question { clip: Clip; choices: Choice[]; answer: number; /** for sound pairs */ kind?: PairKind }

export const ROUND = 10

function shuffle<T>(list: T[], rnd: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(rnd() * (i + 1))
    ;[out[i], out[k]] = [out[k], out[i]]
  }
  return out
}

/** Every answer comes up about equally often, so that guessing the commonest one gets nowhere. Clips missed last time come first more often. */
export function makeRound(lesson: Lesson, book: LessonBook, answers: LessonAnswer[], rnd: () => number = Math.random): Question[] {
  const last = new Map(answers.filter((a) => a.lesson === lesson.id).map((a) => [a.clip, a.right]))
  const weight = (id: string) => (last.get(id) === false ? 4 : last.has(id) ? 1 : 2)
  const pick = <T,>(list: T[], w: (x: T) => number): T => {
    let at = rnd() * list.reduce((n, x) => n + w(x), 0)
    return list.find((x) => (at -= w(x)) < 0) ?? list[list.length - 1]
  }
  const clip = (id: string) => book.clips.get(id)!
  const nPairs = lesson.pairs ? (lesson.clips ? Math.min(ROUND / 2, lesson.pairs.length) : ROUND) : 0
  const questions: Question[] = []

  // which side is heard: as many firsts as seconds
  const sides = shuffle(Array.from({ length: nPairs }, (_, i) => i % 2), rnd)
  let pairs = [...(lesson.pairs ?? [])]
  for (const side of sides) {
    const pair = pick(pairs, (p) => Math.max(...p.flat().map(weight)))
    const id = pick(pair[side], weight)
    // a word that sits in two pairs is asked for once
    pairs = pairs.filter((p) => p !== pair && !p.flat().includes(id))
    const drill = lesson.drills?.[lesson.pairs!.indexOf(pair)]
    questions.push({
      clip: clip(id), answer: side, kind: drill?.kind,
      choices: pair.map((ids, i) => { const c = clip(ids[0]); return { accent: c.accent, word: c.word, meaning: c.meaning, clips: ids, ...(drill ? { kana: c.kana, name: SOUND_NAME[drill.kind][i] } : {}) } }),
    })
  }

  const byAnswer = (c: Clip) => (c.particle ? Math.min(1, c.accent) : c.accent)
  const pool = (lesson.clips ?? []).map(clip)
  const kinds = [...new Set(pool.map(byAnswer))].sort((a, b) => (a || 99) - (b || 99))
  const order = shuffle(Array.from({ length: pool.length ? ROUND - questions.length : 0 }, (_, i) => i), rnd).map((i) => kinds[i % kinds.length])
  const used = new Set(questions.map((q) => q.clip.word))
  for (const kind of order) {
    const fresh = pool.filter((c) => byAnswer(c) === kind && !used.has(c.word))
    const c = pick(fresh.length ? fresh : pool.filter((x) => byAnswer(x) === kind), (x) => weight(x.id))
    used.add(c.word)
    const accents = c.particle ? [c.kana.length - 1, 0] : kinds
    questions.push({
      clip: c, answer: accents.indexOf(c.accent),
      choices: accents.map((accent) => ({ accent, clips: accent === c.accent ? [c.id] : pool.filter((x) => x.accent === accent && x.kana.length === c.kana.length).map((x) => x.id) })),
    })
  }
  return lesson.pairs && lesson.clips ? shuffle(questions, rnd) : questions
}

/** How the last answers of a lesson went. */
export function standing(lesson: string, answers: LessonAnswer[]): { count: number; share: number } | null {
  const recent = answers.filter((a) => a.lesson === lesson).slice(-2 * ROUND)
  return recent.length ? { count: recent.length, share: recent.filter((a) => a.right).length / recent.length } : null
}

export interface SayPair { short: Clip; long: Clip; drill: Drill }
/** Some of the pairs to say, those that went wrong the last time coming up more often. */
function pairsToSay<T>(lesson: Lesson, answers: LessonAnswer[], rnd: () => number, make: (pair: Pair, i: number) => T | null): T[] {
  const last = new Map(answers.filter((a) => a.lesson === sayId(lesson.id)).map((a) => [a.clip, a.right]))
  const all = (lesson.pairs ?? []).flatMap((pair, i) => {
    const made = make(pair, i)
    if (!made) return []
    const known = pair.flat().flatMap((id) => (last.has(id) ? [last.get(id)] : []))
    const weight = known.includes(false) ? 4 : known.length ? 1 : 2
    return [{ made, at: rnd() ** (1 / weight) }]
  })
  return all.sort((a, b) => b.at - a.at).slice(0, 5).map((x) => x.made)
}
/** Both words come from the same source where possible. */
export function makeSayRound(lesson: Lesson, book: LessonBook, answers: LessonAnswer[], rnd: () => number = Math.random): SayPair[] {
  return pairsToSay(lesson, answers, rnd, (pair, i) => {
    const drill = lesson.drills?.[i]
    const [short, long] = pair.map((ids) => book.clips.get(ids[0])!)
    return drill ? { short, long, drill } : null
  })
}

/** Two words that only the pitch tells apart, in the order they are asked for. */
export type PitchPair = [Clip, Clip]
/** Where the pitch falls in a clip, as far as it can be heard: 0 = nowhere. */
export const clipFall = (c: Clip): number => heardFall(c.accent, c.kana.length)
export function makePitchRound(lesson: Lesson, book: LessonBook, answers: LessonAnswer[], rnd: () => number = Math.random): PitchPair[] {
  return pairsToSay(lesson, answers, rnd, (pair): PitchPair => {
    const [a, b] = pair.map((ids) => book.clips.get(ids[0])!)
    return rnd() < 0.5 ? [a, b] : [b, a]
  })
}
