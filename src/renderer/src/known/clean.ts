import { engine } from '@/lib/engine'

/** So that a word being looked up needn't wait for a long list */
const SOME = 200
const found = new Map<string, string | undefined>()
/** Which of these, from a list that another program made, are only pieces around a word, and around which one: 自分で is 自分. Words that are fine aren't in the answer. */
export async function cleanWords(words: string[]): Promise<Map<string, string>> {
  const fresh = [...new Set(words)].filter((w) => !found.has(w))
  for (let i = 0; i < fresh.length; i += SOME) {
    const some = fresh.slice(i, i + SOME), answers = await engine.wordsIn(some)
    some.forEach((w, k) => found.set(w, answers[k] ?? undefined))
  }
  return new Map([...new Set(words)].flatMap((w): [string, string][] => { const of = found.get(w); return of ? [[w, of]] : [] }))
}
