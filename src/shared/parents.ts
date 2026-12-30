import { CAN_DO } from './parents-data'

/** The word that another one follows, by hand; '' when it was said to have none. */
export type Parents = Record<string, string>
const ROWS: Record<string, string> = { え: 'う', け: 'く', げ: 'ぐ', せ: 'す', て: 'つ', ね: 'ぬ', べ: 'ぶ', め: 'む', れ: 'る' }
let verbs: Set<string> | undefined

/** The parent a word has without anybody saying so: 書く for 書ける. Only where there is no doubt. */
export function usualParent(word: string): string | undefined {
  if (!word.endsWith('る')) return undefined
  verbs ??= new Set(CAN_DO.split(' '))
  return verbs.has(word) ? word.slice(0, -2) + ROWS[word.at(-2)!] : undefined
}
export interface Parent { word: string; /** chosen by the user, and not by Yokuyo */ chosen: boolean }
export function parentIn(parents: Parents, forms: string[]): Parent | null {
  for (const f of forms) if (Object.hasOwn(parents, f)) return parents[f] ? { word: parents[f], chosen: true } : null
  for (const f of forms) { const word = usualParent(f); if (word) return { word, chosen: false } }
  return null
}
/** Links can go on from word to word, but not without end. */
export const DEEPEST = 8
/** Everything above a word, the nearest first. */
export function parentsOf(parents: Parents, forms: string[]): string[] {
  const out: string[] = []
  for (let p = parentIn(parents, forms); p && out.length < DEEPEST && !out.includes(p.word); p = parentIn(parents, [p.word])) out.push(p.word)
  return out
}
