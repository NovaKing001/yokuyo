/** The other words that a piece of text could be: 証し is a noun and a form of 証す, 降って is 降る and, more rarely, 下る in another spelling.
 *  Yomitan lists every one that its rules reach. Here the one that fits the sentence comes first, and these come after it. */
import type { TextToken } from '@shared/types'
import { inflecting } from './analyze'

export interface Other { /** in the token */ from: number; to: number; word: string; kind: 'n' | 'v'; /** whether the endings after the token belong to it too */ endings: boolean; /** one of several that the ending allows, so only a common word is worth showing */ guess?: boolean }

const KANJI = /[\p{Script=Han}々]/u
const I = 'いきぎしちにびみり', E = 'えけげせてねべめれ', U = 'うくぐすつぬぶむる'
/** 読ん is 読む, 読ぶ or 読ぬ; a dictionary knows which of them there are. */
const BEFORE_TE: Record<string, string> = { っ: 'うつる', ん: 'むぶぬ', い: 'くぐ' }

/** Verbs that have this as the form that ます follows. */
const verbsOf = (text: string): string[] => {
  const last = text.at(-1)!, at = I.indexOf(last)
  return [...(at >= 0 ? [text.slice(0, -1) + U[at]] : []), ...(at >= 0 || E.includes(last) ? [text + 'る'] : [])]
}

export function othersOf(t: TextToken, next?: TextToken): Other[] {
  const { surface } = t, word = t.dictionaryForm ?? surface
  if (!KANJI.test(surface)) return []
  const to = surface.length, out: Other[] = []
  const verb = (w: string, endings = false, from = 0, end = to): void => { if (w !== word) out.push({ from, to: end, word: w, kind: 'v', endings }) }
  if (t.pos === '名詞' && /[ぁ-ん]$/.test(surface)) verbsOf(surface).forEach((w) => verb(w))
  if (!inflecting(t.pos)) return out
  if (surface !== word && /[ぁ-ん]$/.test(surface) && !(next && inflecting(t.pos) && /^(助動詞|助詞)$/.test(next.pos) && /^(て|で|た|だ|ちゃ|じゃ|ます|まし|ませ|ない|なかっ|なく|たい|たく|たら|ば)$/.test(next.surface))) out.push({ from: 0, to, word: surface, kind: 'n', endings: false })
  if (next && /^[てでただちじ]/.test(next.surface)) for (const u of BEFORE_TE[surface.at(-1)!] ?? '') { const w = surface.slice(0, -1) + u; if (w !== word) out.push({ from: 0, to, word: w, kind: 'v', endings: true, guess: true }) }
  // 逃げ去る is one word, and 逃げる and 去る are in it.
  const two = /^(\p{Script=Han}+[ぁ-ん]+)(\p{Script=Han}.*)$/u.exec(word)
  if (two && surface.startsWith(two[1])) {
    verbsOf(two[1]).forEach((w) => verb(w, false, 0, two[1].length))
    verb(two[2], true, two[1].length)
  }
  return out
}
