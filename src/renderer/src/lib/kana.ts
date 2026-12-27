import type { FuriganaPart, LineText, TextToken } from '@shared/types'

const SMALL = /[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]/
const KANA = /[\u3041-\u3096\u30a1-\u30faー]/

/** Splits kana into morae: small ゃゅょ and vowels join the kana before them; っ, ん and ー stand alone. */
export function splitMorae(kana: string): string[] {
  const out: string[] = []
  for (const ch of kana) {
    if (SMALL.test(ch) && out.length) out[out.length - 1] += ch
    else if (KANA.test(ch)) out.push(ch)
  }
  return out
}

export interface PartMorae { part: FuriganaPart; from: number; count: number }

/** Which morae of the line each furigana part covers. Counts always add up to the token's. */
export function partMorae(token: TextToken): PartMorae[] {
  const out: PartMorae[] = []
  let used = 0
  token.furigana.forEach((part, i) => {
    const last = i === token.furigana.length - 1
    const left = token.moraCount - used
    const count = last ? left : Math.min(left, splitMorae(part.ruby ?? part.text).length)
    out.push({ part, from: token.moraStart + used, count })
    used += count
  })
  return out
}

/** Kana as the line writes them: readings turn を into お and は into わ, which looks like a mistake on the stage. */
export function writtenMorae(line: LineText): string[] {
  const out = line.morae.map((m) => m.kana)
  for (const t of line.tokens) {
    const own = splitMorae(t.surface)
    if (own.length === t.moraCount && own.join('') === t.surface) own.forEach((k, i) => { out[t.moraStart + i] = k })
  }
  return out
}

/** Anki's furigana notation: a space, the kanji, the reading in brackets. */
export function ankiFurigana(line: LineText): string {
  return line.tokens
    .map((t) => t.furigana.map((p) => (p.ruby ? ` ${p.text}[${p.ruby}]` : p.text)).join(''))
    .join('')
    .trim()
}
