import type { KnownLevel, KnownWords, LineText, TextToken } from '@shared/types'
import { findLevel, formsOf, lineLevels, phrases, wordHeads } from './known'

/** How many different words of a line have one of these levels. A phrase that is marked as one counts once, and so does a word that comes twice. */
export function countWords(text: LineText, words: KnownWords, levels: KnownLevel[], missing?: (t: TextToken) => boolean): number {
  const heads = wordHeads(text)
  const each = lineLevels(text, words, heads, missing)
  const out = new Set<string>()
  const taken = new Set<number>()
  const add = (i: number, name: string) => { const level = each[i]; if (level !== null && levels.includes(level)) out.add(name) }
  // The same choice as in lineLevels.
  for (const { from, to } of phrases(text, (forms) => findLevel(words, forms), heads)) {
    const at = Array.from({ length: to - from + 1 }, (_, k) => from + k)
    if (at.some((i) => taken.has(i))) continue
    at.forEach((i) => taken.add(i))
    add(from, at.map((i) => text.tokens[i].surface).join(''))
  }
  text.tokens.forEach((t, i) => {
    if (taken.has(i) || heads[i] < 0) return
    // する and いる after another word can have a level of their own, which their endings share.
    if (heads[i] === i || each[i] !== each[i - 1]) add(i, formsOf(t).at(-1)!)
  })
  return out.size
}

/** `most`: 1 is i+1, 0 is any number. */
export const stopsFor = (count: number, most: number): boolean => count > 0 && (!most || count <= most)
