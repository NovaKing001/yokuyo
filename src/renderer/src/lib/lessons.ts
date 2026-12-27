import type { LessonAnswer } from '@shared/types'
import { patternOf, type PatternId } from './patterns'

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
export interface Lesson { id: string; pairs?: Pair[]; clips?: string[] }
export interface LessonBook { clips: Map<string, Clip>; lessons: Lesson[] }

export const LESSON_TEXT: Record<string, { title: string; about: string }> = {
  pairs: { title: 'Same kana, different word', about: 'Rain or candy? Two words that only the pitch tells apart.' },
  two: { title: 'Two kana', about: 'Does the voice start high and fall, or start low and rise?' },
  three: { title: 'Three kana', about: 'Three melodies: it falls early, falls late, or stays up.' },
  four: { title: 'Four kana', about: 'Four melodies in longer words.' },
  particle: { title: 'What happens on が', about: 'Some words sound the same until a particle follows. Listen for whether が stays up.' },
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

export interface Choice { accent: number; /** the word, where it is what tells the choices apart */ word?: string; meaning?: string; /** recordings to compare with */ clips: string[] }
export interface Question { clip: Clip; choices: Choice[]; answer: number }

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
    questions.push({ clip: clip(id), answer: side, choices: pair.map((ids) => { const c = clip(ids[0]); return { accent: c.accent, word: c.word, meaning: c.meaning, clips: ids } }) })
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
