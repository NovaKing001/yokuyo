import type { LineText, Mora, SaidMora, TextToken } from '@shared/types'
import { furigana } from './furigana'
import { isKana, splitMorae, toHira, toRomaji } from './kana'

const vowel = (kana: string): string => /[aiueo]$/.exec(toRomaji(toHira(kana)))?.[0] ?? ''
const LONG: Record<string, string> = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' }
const SAME: Record<string, string> = { ぢ: 'じ', づ: 'ず', を: 'お', ゐ: 'い', ゑ: 'え' }

/** Kana by sound: ー and the う of とう become the vowel that is heard. */
function sounds(morae: string[]): string[] {
  const out: string[] = []
  for (const k of morae) {
    const h = toHira(k)
    const before = out.length ? vowel(out[out.length - 1]) : ''
    out.push(h === 'ー' ? LONG[before] ?? h : h === 'う' && before === 'o' ? 'お' : h === 'い' && before === 'e' ? 'え' : SAME[h] ?? h.replace(/^[ぢ](?=.)/, 'じ'))
  }
  return out
}

/** Do these kana stand for the same sounds? とう and トオ do, はし and ハジ don't. */
export const sameSound = (a: string[], b: string[]): boolean => sounds(a).join() === sounds(b).join()

/** For each mora that was said, the mora of the text it belongs to: the pairing with the fewest changes. */
function pair(text: string[], said: string[]): number[] {
  const [n, m] = [text.length, said.length]
  const cost = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i ? (j ? 0 : i) : j)))
  const step = (i: number, j: number) => cost[i - 1][j - 1] + (text[i - 1] === said[j - 1] ? 0 : vowel(text[i - 1]) === vowel(said[j - 1]) ? 1 : 1.5)
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) cost[i][j] = Math.min(step(i, j), cost[i - 1][j] + 1, cost[i][j - 1] + 1)
  const at = new Array<number>(m).fill(-1)
  for (let i = n, j = m; j > 0;) {
    if (i && cost[i][j] === step(i, j)) at[--j] = --i
    else if (i && cost[i][j] === cost[i - 1][j] + 1) i--
    else j--
  }
  // what the text doesn't have goes with the mora before it
  for (let j = 0; j < m; j++) if (at[j] < 0) at[j] = j ? at[j - 1] : at.find((x) => x >= 0) ?? 0
  return at
}

/** The usual spelling of what was heard: きょお → きょう. */
function spelled(kana: string[], katakana: boolean): string[] {
  if (katakana) return kana
  return kana.map((k, i) => {
    const h = toHira(k)
    const before = i ? vowel(kana[i - 1]) : ''
    return h === 'お' && before === 'o' ? 'う' : h === 'え' && before === 'e' ? 'い' : h
  })
}

/** The line as the synthetic voice said it: its reading of each word and its accents, on the words of the dictionary. */
export function asSaid(line: LineText, said: SaidMora[]): LineText {
  if (!said.length || !line.morae.length) return line
  const own = line.morae.map((m) => m.kana)
  const at = pair(sounds(own), sounds(said.map((s) => s.kana)))
  const tokens: TextToken[] = []
  const morae: Mora[] = []
  line.tokens.forEach((t, tokenIndex) => {
    const mine = said.filter((_, j) => line.morae[at[j]].tokenIndex === tokenIndex)
    const written = own.slice(t.moraStart, t.moraStart + t.moraCount)
    const same = mine.length === written.length && (() => {
      // the word before decides what a leading ー or う stands for, so compare in place
      const from = said.indexOf(mine[0])
      const a = sounds(own.slice(0, t.moraStart + t.moraCount)).slice(t.moraStart)
      const b = sounds(said.slice(0, from + mine.length).map((s) => s.kana)).slice(from)
      return a.every((k, i) => k === b[i])
    })()
    const kana = same ? written : spelled(mine.map((m) => m.kana), /^[ァ-ヺー]+$/.test(t.surface))
    const next: TextToken = { ...t, moraStart: morae.length, moraCount: mine.length }
    if (!same && mine.length) {
      next.reading = toHira(kana.join(''))
      next.furigana = isKana(t.surface) && splitMorae(t.surface).length === mine.length ? [{ text: t.surface }] : furigana(t.surface, next.reading)
    }
    tokens.push(next)
    mine.forEach((m, i) => morae.push({ kana: kana[i], tokenIndex, high: m.high, ...(m.dropAfter ? { dropAfter: true } : {}) }))
  })
  return { text: line.text, tokens, morae }
}
