import type { KnownLevel, KnownWords, LineText, TextToken } from '@shared/types'

export type KnownSource = 'own' | 'asb' | 'anki'
export interface Found { level: KnownLevel; source: KnownSource }

const get = (r: Record<string, KnownLevel>, w: string): KnownLevel | undefined => (Object.hasOwn(r, w) ? r[w] : undefined)

/** `forms`: how the word is written, the way it stands in the text first. */
export function findLevel(words: KnownWords, forms: string[]): Found | null {
  const list = [...new Set(forms.map((f) => f.normalize('NFKC')))]
  for (const [source, ...maps] of [['own', words.own], ['asb', words.asb, words.asbBase], ['anki', words.anki]] as [KnownSource, ...Record<string, KnownLevel>[]][]) {
    for (const map of maps) for (const f of list) {
      const level = get(map, f)
      if (level !== undefined) return { level, source }
    }
  }
  return null
}

export const formsOf = (t: TextToken): string[] => (t.dictionaryForm ? [t.surface, t.dictionaryForm] : [t.surface])
/** Particles are not words to learn. */
const small = (t: TextToken): boolean => t.pos === '助詞' || t.pos === '助動詞'
const JOIN = /^(て|で|ちゃ|じゃ)$/
/** What only goes on with the word before it: て and た, the いる of ている, and the する of 勉強する. */
function goesOn(t: TextToken, before: TextToken | undefined, tied: boolean): boolean {
  if (!before) return false
  const verb = before.pos === '動詞' || before.pos === '形容詞' || tied
  if (t.pos === '助動詞') return verb
  if (t.pos === '助詞') return verb && /^(て|で|ば|ちゃ|じゃ|たり|だり|ながら)$/.test(t.surface)
  if (t.pos !== '動詞') return false
  if (tied && before.pos === '助詞' && JOIN.test(before.surface)) return /^(いる|る|ある|おる|しまう|くる|来る|いく|行く|おく|みる|くれる|もらう|あげる|いただく|くださる)$/.test(t.dictionaryForm ?? t.surface)
  return t.dictionaryForm === 'する' && before.pos === '名詞'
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
/** As in engine/text/scan.ts, which finds the phrases that the pop-up shows. */
const LONGEST = 7
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+$/u
const KANJI = /[\p{Script=Han}々]/u
/** Phrases of several words that have a level of their own, such as お疲れさまでした: the pop-up marks them as one, so they look like one. The longest goes first. */
export function phrases<T>({ tokens }: LineText, find: (forms: string[]) => T | null | undefined, heads: number[]): { from: number; to: number; hit: T }[] {
  const found: { from: number; to: number; hit: T }[] = []
  tokens.forEach((first, a) => {
    if (small(first) || !JAPANESE.test(first.surface)) return
    let before = first.surface
    for (let b = a + 1; b < tokens.length && b < a + LONGEST && JAPANESE.test(tokens[b].surface); b++) {
      const forms = formsOf(tokens[b]).map((f) => before + f).filter((f) => f.length > 3 || KANJI.test(f))
      before += tokens[b].surface
      const hit = forms.length ? find(forms) : null
      if (!hit) continue
      let to = b
      while (to + 1 < tokens.length && heads[to + 1] >= a && heads[to + 1] <= to) to++ // with its endings
      found.push({ from: a, to, hit })
    }
  })
  return found.sort((x, y) => y.to - y.from - (x.to - x.from))
}
const NOTHING: KnownWords = { own: {}, asb: {}, asbBase: {}, anki: {} }
/** The level of each token of a line: 0 for a word never met, null for what isn't one. */
export function lineLevels(text: LineText, words: KnownWords, heads = wordHeads(text), /** no dictionary has it, so it counts as ignored */ missing?: (t: TextToken) => boolean): (KnownLevel | null)[] {
  const out: (KnownLevel | null)[] = []
  heads.forEach((h, i) => {
    const t = text.tokens[i]
    if (h < 0) return out.push(null)
    if (h === i) return out.push(findLevel(words, formsOf(t))?.level ?? (missing?.(t) ? -1 : 0))
    // The する of 勉強する and the いる of ている go with the word before them, but the pop-up opens them as words of their own, so a level of their own shows.
    const own = t.pos === '動詞' ? findLevel(words, [t.dictionaryForm ?? t.surface]) : null
    out.push(own ? own.level : out[i - 1])
  })
  // Particles and です are nothing to learn, so only a mark made by hand shows on them, with their endings: でした.
  text.tokens.forEach((t, i) => {
    if (heads[i] >= 0 || !small(t) || !isWord(t.surface)) return
    const own = findLevel({ ...NOTHING, own: words.own }, formsOf(t))
    if (own) out[i] = own.level
    else if (t.pos === '助動詞' && text.tokens[i - 1]?.pos === '助動詞' && heads[i - 1] < 0) out[i] = out[i - 1]
  })
  const taken = new Set<number>()
  for (const { from, to, hit: { level } } of phrases(text, (forms) => findLevel(words, forms), heads)) {
    const at = Array.from({ length: to - from + 1 }, (_, k) => from + k)
    if (at.some((i) => taken.has(i))) continue
    for (const i of at) { taken.add(i); out[i] = level }
  }
  return out
}

/** One look for each level; see known.css. */
export type KnownMark = 'l0' | 'l1' | 'l2' | 'l3' | 'l4' | 'l5'
/** What is drawn under a word; nothing for one of the best level, unless that is asked for. */
export const markOf = (level: KnownLevel | null, all: boolean): KnownMark | undefined =>
  level === null || level === -1 || (level === 5 && !all) ? undefined : `l${level}`

export const SOURCE_NAMES: Record<KnownSource, string> = { own: 'Marked by you', asb: 'From asbplayer', anki: 'From Anki' }
