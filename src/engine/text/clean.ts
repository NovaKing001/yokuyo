/** Lists of known words from other programs have pieces of text in them, cut with their endings and particles: 自分で, されるの, 下げて. This finds the word that each is about. */
import { analyzeLine } from './analyze'
import { onlyWord, wordHeads } from './heads'
import type { TextTools } from './dict'
import type { WordIndex } from './lookup'

const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+$/u
const KANJI = /[\p{Script=Han}々]/u
/** Undefined for what is a word itself, for an expression of several words, and for what can't be told. */
export function wordIn(piece: string, tools: TextTools, index: WordIndex): string | undefined {
  const text = piece.normalize('NFKC').trim()
  // A few kana alone could be anything.
  if (!JAPANESE.test(text) || text.length > 20 || text.length < (KANJI.test(text) ? 2 : 3)) return undefined
  const line = analyzeLine(text, tools)
  const t = line.tokens[0]
  // the の of されるの
  const heads = wordHeads(line).map((h, i) => (i && /^[のん]$/.test(line.tokens[i].surface) ? -1 : h))
  if (onlyWord(heads, 0, line.tokens.length - 1) !== 0 || t.kind) return undefined
  const word = t.dictionaryForm ?? t.surface
  if (word === text) return undefined
  // 本当に is in the dictionary as it is.
  if (index.exact(text, '')?.word.meaning) return undefined
  return KANJI.test(word) || index.entry({ surface: word, lemma: word, pos: t.pos }) ? word : undefined
}
