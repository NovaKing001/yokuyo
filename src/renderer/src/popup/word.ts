import type { Picked } from '@shared/anki'
import type { AnkiWord, DictWord, LineText, WordRange } from '@shared/types'
import { spellingsOf } from '@/dictionary/own'
import { wholeWord, wordPattern } from '@/dictionary/words'
import { cardOf } from '@/lib/review'
import { pickText } from '@/lib/wordgraph'

/** In Anki's way: 食[た]べる. Kana at both ends stay outside. */
export function furiganaOf({ word, kana }: Pick<DictWord, 'word' | 'kana'>): string {
  if (!kana || word === kana || !/[\p{Script=Han}々]/u.test(word)) return word
  let a = 0
  while (a < word.length && word[a] === kana[a]) a++
  let b = 0
  while (b < word.length - a && b < kana.length - a && word[word.length - 1 - b] === kana[kana.length - 1 - b]) b++
  return `${word.slice(0, a)}${a ? ' ' : ''}${word.slice(a, word.length - b)}[${kana.slice(a, kana.length - b)}]${word.slice(word.length - b)}`
}

/** What a card about this word holds. `at`: where it stands in the sentence. `picked`: what is highlighted in its definitions */
export const ankiWordOf = (word: DictWord, at?: [number, number], picked?: { text: string; at: Picked[] }): AnkiWord => ({
  word: word.word, kana: word.kana, furigana: furiganaOf(word), accents: word.accents, patterns: word.accents.map((a) => wordPattern(word, a)), meaning: word.meaning, spellings: spellingsOf(word), at, ...(picked ? { picked } : {}),
})

/** The word at these characters of a line as the daily review keeps it, with its endings. */
export function reviewWord(text: LineText, chars: WordRange): { range: WordRange; card: string } | null {
  let at = 0
  const inside = text.tokens.flatMap((t, i) => { const a = at; at += t.surface.length; return a < chars.to && at > chars.from ? [i] : [] })
  if (!inside.length) return null
  const range = wholeWord(text, { from: inside[0], to: inside[inside.length - 1] })
  return { range, card: cardOf(pickText(text, range), text.tokens.slice(range.from, range.to + 1).map((t) => t.reading).join('')) }
}
