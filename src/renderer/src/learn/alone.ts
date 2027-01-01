import type { KnownLevel, KnownWords, LineText, TextToken } from '@shared/types'
import type { NewWord } from '@/books/count'
import { wordHeads } from '@/lib/known'
import { wordsWith } from '@/lib/knownStop'

/** A sentence and how well each of its words is known, to find those with only one word to learn. `place` is for whoever made it. */
export interface Scanned<P = unknown> {
  place: P
  size: number
  /** dictionary forms of its words */
  forms: string[]
  /** the different words in it, as “Pause for certain words” counts them, with the forms that each of them covers: 気 in 気がする */
  hits: { level: KnownLevel; forms: string[] }[]
}

/** Needs to know first what the pop-up opens in the line; see known/missing.ts. */
export function scanLine<P>(line: LineText, words: KnownWords, levels: KnownLevel[], place: P, missing?: (t: TextToken) => boolean): Scanned<P> {
  let at = 0
  const heads = wordHeads(line)
  const all = line.tokens.flatMap((t, i) => { const from = at; at += t.surface.length; return heads[i] === i ? [{ form: t.dictionaryForm || t.surface, from }] : [] })
  return {
    place, size: line.text.length, forms: [...new Set(all.map((w) => w.form))],
    hits: wordsWith(line, words, levels, missing).map((h) => ({ level: h.level, forms: [...new Set([h.names[0], ...all.filter((w) => w.from >= h.at && w.from < h.to).map((w) => w.form)])] })),
  }
}

/** For each word, the sentences in which no other word has one of these statuses. `gone`: words that are known by now */
export function aloneIn<P>(all: Scanned<P>[], levels: readonly KnownLevel[], gone: ReadonlySet<string> = new Set()): (word: Pick<NewWord, 'form' | 'forms'>) => Scanned<P>[] {
  const by = new Map<string, { s: Scanned<P>; hits: string[][] }[]>()
  for (const s of all) {
    const hits = s.hits.filter((h) => levels.includes(h.level) && !h.forms.some((f) => gone.has(f))).map((h) => h.forms)
    for (const f of s.forms) { const had = by.get(f); if (had) had.push({ s, hits }); else by.set(f, [{ s, hits }]) }
  }
  return ({ form, forms }) => {
    const own = new Set([form, ...forms])
    return [...new Set([...own].flatMap((f) => by.get(f) ?? []))].filter(({ hits }) => hits.every((h) => h.some((f) => own.has(f)))).map(({ s }) => s)
  }
}
