import type { TextToken } from '@shared/types'
import { isTeNai } from './endings'

/** Named as Yomitan users know them. */
const BY_WORD: Record<string, string> = { ます: 'polite', たい: '-tai', ない: 'negative', ん: 'negative', ぬ: 'negative', ず: 'negative', う: 'volitional', よう: 'volitional', て: '-te', で: '-te', ば: '-ba', ちゃ: '-cha', じゃ: '-cha', ながら: '-nagara', てる: '-te iru', でる: '-te iru', てく: '-te iku', でく: '-te iku', とる: '-te iru', どる: '-te iru', とく: '-te oku', どく: '-te oku', たげる: '-te ageru', だげる: '-te ageru', ちゃう: '-chau', じゃう: '-chau', ちまう: '-chimau', じまう: '-chimau', たり: '-tari', だり: '-tari', せる: 'causative', させる: 'causative' }
/** う and え-row, for 行く and 行け */
const E: Record<string, string> = { う: 'え', く: 'け', ぐ: 'げ', す: 'せ', つ: 'て', ぬ: 'ね', ぶ: 'べ', む: 'め', る: 'れ' }

function name(t: TextToken, before: TextToken): string | undefined {
  const word = t.dictionaryForm ?? t.surface
  // The copula of 行くだろう follows a whole word, the だ of 飲んだ only a part of one.
  // 読んでた is cut into で and た, 見てた into てる and た.
  const te = before.pos === '助詞' && /^[てで]$/.test(before.surface)
  if (/^[ただ]ら$/.test(t.surface)) return te || before.dictionaryForm ? '-tara' : undefined
  if (word === 'た' || word === 'だ') return (te || before.dictionaryForm) && /^[ただ]$/.test(t.surface) ? 'past' : undefined
  if (t.surface === 'さ' && word === 'する') return 'causative'
  if (word === 'れる' || word === 'られる') {
    if (before.dictionaryForm === 'する' && before.surface === 'さ') return 'passive'
    if (/^(せる|させる)$/.test(before.dictionaryForm ?? '')) return 'passive'
    if (word === 'られる') return 'potential or passive'
    return /[かがさざただなばまらわ]$/.test(before.surface) ? 'passive' : 'potential'
  }
  if (isTeNai(t, before)) return 'negative'
  return t.pos === '助動詞' || t.pos === '助詞' || t.pos === '動詞' ? BY_WORD[word] : undefined
}

/** What the text does to the word at `from`, whose endings go on until `to`: 食べられなかった is potential or passive, negative, past. */
export function formNames(tokens: TextToken[], from: number, to: number): string[] {
  while (from <= to && !/^(動詞|形容詞)$/.test(tokens[from].pos)) from++ // 勉強した
  if (from > to) return []
  const out: string[] = []
  for (let k = from + 1; k <= to; k++) { const n = name(tokens[k], tokens[k - 1]); if (n) out.push(n) }
  // Nothing but い is left out between て and た, ます or ない.
  for (let k = from + 1, at = 0; k <= to; k++) {
    const n = name(tokens[k], tokens[k - 1])
    if (n === '-te' && k < to && (/^(た|たり|ます|ない|たい|て)$/.test(tokens[k + 1].dictionaryForm ?? tokens[k + 1].surface))) out[at] = '-te iru'
    if (n) at++
  }
  const { pos, surface, dictionaryForm: word } = tokens[from]
  if (to > from || !word) return out
  if (pos === '形容詞' && surface === word.slice(0, -1) + 'く') return ['-ku']
  if (pos === '動詞' && (surface === word.slice(0, -1) + E[word.at(-1)!] || /[ろよ]$/.test(surface) || surface === 'こい' || surface === '来い')) return ['imperative']
  return out
}
