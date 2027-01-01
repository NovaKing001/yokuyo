/** Which tokens of a line are words that can be known, and which are only endings and particles. */
import type { LineText, TextToken } from '@shared/types'
import { isTeNai, isVerbEnding } from './endings'

/** Particles are not words to learn. */
export const small = (t: TextToken): boolean => t.pos === '助詞' || t.pos === '助動詞'
const JOIN = /^(て|で|ちゃ|じゃ)$/
/** What only goes on with the word before it: て and た, られる, the いる of ている, and the する of 勉強する. */
function goesOn(t: TextToken, before: TextToken | undefined, tied: boolean): boolean {
  if (!before) return false
  const verb = before.pos === '動詞' || before.pos === '形容詞' || tied
  if (t.pos === '助動詞') return verb
  if (t.pos === '助詞') return verb && /^(て|で|ば|ちゃ|じゃ|たり|だり|ながら)$/.test(t.surface)
  if (isTeNai(t, before)) return tied
  if (t.pos !== '動詞') return false
  if (isVerbEnding(t, before)) return verb || before.pos === '名詞'
  if (tied && before.pos === '助詞' && JOIN.test(before.surface)) return /^(いる|る|ある|おる|しまう|くる|来る|いく|行く|おく|みる|くれる|もらう|あげる|いただく|くださる)$/.test(t.dictionaryForm ?? t.surface)
  return (t.dictionaryForm ?? t.surface) === 'する' && before.pos === '名詞'
}
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々]/u
const NUMBER = /^[\d０-９.,．，〇一二三四五六七八九十百千万億]+$/

/** Whether a piece of text is a word that can have a level. */
export const isWord = (s: string): boolean => WORD.test(s) && !NUMBER.test(s)

/** For each token of a line the one that its word begins with, itself for most; -1 for what isn't a word. Endings go with their word. */
export function wordHeads(text: LineText): number[] {
  const out: number[] = []
  let tied = false
  text.tokens.forEach((t, i) => {
    tied = goesOn(t, text.tokens[i - 1], tied)
    out.push(tied ? out[i - 1] : !small(t) && t.moraCount && isWord(t.surface) ? i : -1)
  })
  return out
}
/** The word that a run of tokens is about when there is only one in it: 自分 in 自分で, 存在 in 存在する. Undefined for an expression of several words, and for one of particles alone. */
export function onlyWord(heads: number[], from: number, to: number): number | undefined {
  const inside = new Set(heads.slice(from, to + 1).filter((h) => h >= from))
  return inside.size === 1 ? [...inside][0] : undefined
}
