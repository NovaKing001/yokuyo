import type { SpokenMelody } from '@shared/types'
import { beginning, heardFall, judgeAccent, LONGEST, readMelody, SHORTEST } from '@engine/core/accent'
import type { LineData } from '@/studio/controller'
import { patternOf, wordPatterns, type PatternId } from './patterns'

/** A line that is one word, with or without a particle, and what its accent sounds like. */
export interface AccentWord {
  /** the kana that are judged */
  kana: string[]
  /** all kana of the line, needed to find these in a recording */
  all: string[]
  /** 0 = no fall within `kana` */
  fall: number
  pattern: PatternId
}
export function accentWord({ text }: Pick<LineData, 'text'>): AccentWord | null {
  if (!text) return null
  const words = wordPatterns(text)
  if (words.length !== 1) return null
  const [{ from, to, pattern }] = words
  const spoken = text.tokens.filter((t) => t.moraCount)
  if (text.tokens[from] !== spoken[0]) return null
  const own = text.tokens[to].moraStart + text.tokens[to].moraCount
  // Of longer lines only the word itself is judged, where it isn't too long either.
  const n = text.morae.length <= LONGEST ? text.morae.length : own
  if (n < SHORTEST || n > LONGEST) return null
  // Two falls are two words, whatever the grammar says.
  if (text.morae.filter((m) => m.dropAfter).length > 1) return null
  const all = text.morae.map((m) => m.kana)
  const fall = heardFall(text.morae.findIndex((m) => m.dropAfter) + 1, n)
  return { kana: all.slice(0, n), all, fall, pattern: fall ? patternOf(fall, own) : pattern }
}

export type AccentVerdict = { word: AccentWord; verdict: 'right' | 'unsure' } | { word: AccentWord; verdict: 'wrong'; heard: number }
/** Null when it can't be compared. */
export function accentVerdict(word: AccentWord, line: Pick<LineData, 'points' | 'timings'>, said: SpokenMelody): AccentVerdict | null {
  const n = word.kana.length
  const original = readMelody(line.points, line.timings.slice(0, n))
  if (!original || !said.fits) return null
  return { word, ...judgeAccent(beginning(said.heights, n), original, word.fall) }
}
