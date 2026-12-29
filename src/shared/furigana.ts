import { KNOWN_LEVELS } from './known'
import type { KnownLevel } from './types'

/** What the user said about the furigana of a single word. It goes before every other choice, except for furigana being off. */
export type FuriganaRule = 'always' | 'never'
/** By how the word is written, NFKC. */
export type FuriganaWords = Record<string, FuriganaRule>
const MOST = 20_000

/** Whatever a settings file holds, made safe. */
export function cleanFuriganaWords(v: unknown): FuriganaWords {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v).filter(([w, r]) => w && w.length <= 60 && (r === 'always' || r === 'never')).slice(0, MOST))
}
export const cleanFuriganaLevels = (v: unknown[]): KnownLevel[] => KNOWN_LEVELS.map((l) => l.level).filter((l) => v.includes(l))
