import type { FuriganaRule, FuriganaWords } from '@shared/furigana'
import { usualParent } from '@shared/parents'
import type { KnownLevel, LineText } from '@shared/types'
import { formsOf, phrases, wordHeads } from './known'

const KANJI = /[\p{Script=Han}々〆ヶ0-9０-９A-Za-z]/u
/** Kana has no furigana, so there is nothing to choose for it. */
export const canHaveFurigana = (word: string): boolean => KANJI.test(word)

const nfkc = (w: string) => w.normalize('NFKC')
export function ruleOf(words: FuriganaWords, forms: string[]): FuriganaRule | undefined {
  const w = forms.map(nfkc).find((f) => Object.hasOwn(words, f))
  return w === undefined ? undefined : words[w]
}
/** The words with this rule for every spelling of one word; undefined takes its rule away. */
export function withRule(words: FuriganaWords, forms: string[], rule: FuriganaRule | undefined): FuriganaWords {
  const out = { ...words }
  for (const f of forms.map(nfkc)) if (!rule) delete out[f]; else if (canHaveFurigana(f)) out[f] = rule
  return out
}

/** 書ける has the furigana that was chosen for 書く. */
const withBase = (forms: string[]): string[] => { const base = usualParent(forms.at(-1)!); return base ? [...forms, base] : forms }
const NONE: undefined[] = []
/** What was chosen for each token of a line, by its word. As with the levels, the longest phrase wins, and endings go with their word. */
export function furiganaRules(line: LineText, words: FuriganaWords, heads = wordHeads(line)): (FuriganaRule | undefined)[] {
  if (!Object.keys(words).length) return NONE
  const out: (FuriganaRule | undefined)[] = []
  line.tokens.forEach((t, i) => out.push(heads[i] >= 0 && heads[i] < i ? out[heads[i]] : ruleOf(words, withBase(formsOf(t)))))
  const taken = new Set<number>()
  for (const { from, to, hit } of phrases(line, (forms) => ruleOf(words, forms), heads)) {
    const at = Array.from({ length: to - from + 1 }, (_, k) => from + k)
    if (at.some((i) => taken.has(i))) continue
    for (const i of at) { taken.add(i); out[i] = hit }
  }
  return out
}

export interface ByStatus { levels: KnownLevel[]; /** also what has no status to show */ plain: boolean }
/** Whether the status of each token asks for furigana. Without statuses every word is one to learn. */
export const statusWants = (line: LineText, heads: number[], levels: (KnownLevel | null)[] | null, by: ByStatus): boolean[] =>
  line.tokens.map((_, i) => {
    if (!levels) return true
    const l = levels[i]
    // The same words that readMarks() in books/words.ts leaves without a mark: with furigana they would look known and unknown at once.
    return l === null || (l === 0 && line.tokens[heads[i]]?.kind === 'grammar') ? by.plain : by.levels.includes(l)
  })
