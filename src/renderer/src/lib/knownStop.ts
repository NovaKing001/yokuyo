import type { KnownLevel, KnownWords, LineText, TextToken } from '@shared/types'
import { findLevel, formsOf, lineLevels, openedIn, phrases, shownPhrase, wordHeads } from './known'

/** `at`: where the word begins in the line, and `to` where it ends; `names`: how it is written */
export interface Hit { at: number; to: number; names: string[]; level: KnownLevel }
/** The different words of a line that have one of these levels, in their order. A phrase that is marked as one counts once, and so does a word that comes twice. */
export function wordsWith(text: LineText, words: KnownWords, levels: KnownLevel[], missing?: (t: TextToken) => boolean): Hit[] {
  const heads = wordHeads(text)
  const each = lineLevels(text, words, heads, missing)
  const out = new Map<string, Hit>()
  const begins = (i: number) => text.tokens.slice(0, i).reduce((n, t) => n + t.surface.length, 0)
  const taken = new Set<number>()
  const add = (i: number, name: string, to = begins(i + 1)) => { const level = each[i]; if (level !== null && levels.includes(level) && !out.has(name)) out.set(name, { at: begins(i), to, names: [name, text.tokens[i].surface], level }) }
  const opened = openedIn(text)
  if (opened) {
    // The words that the pop-up opens, each once.
    text.tokens.forEach((t, i) => {
      const o = shownPhrase(words, opened[i])
      if (o) { if (o.from === begins(i)) add(i, o.word, o.to) } else if (heads[i] === i || (heads[i] >= 0 && each[i] !== each[i - 1])) add(i, formsOf(t).at(-1)!)
    })
    return [...out.values()].sort((a, b) => a.at - b.at)
  }
  // The same choice as in lineLevels.
  for (const { from, to } of phrases(text, (forms, phrase) => findLevel(words, forms, phrase), heads)) {
    const at = Array.from({ length: to - from + 1 }, (_, k) => from + k)
    if (at.some((i) => taken.has(i))) continue
    at.forEach((i) => taken.add(i))
    add(from, at.map((i) => text.tokens[i].surface).join(''), begins(to + 1))
  }
  text.tokens.forEach((t, i) => {
    if (taken.has(i) || heads[i] < 0) return
    // する and いる after another word can have a level of their own, which their endings share.
    if (heads[i] === i || each[i] !== each[i - 1]) add(i, formsOf(t).at(-1)!)
  })
  return [...out.values()].sort((a, b) => a.at - b.at)
}

/** `most`: 1 is i+1, 0 is any number. */
export const stopsFor = (count: number, most: number): boolean => count > 0 && (!most || count <= most)
