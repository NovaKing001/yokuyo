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

/** The level of each token of a line: 0 for a new word, null for what isn't one. Endings go with their word. */
export function lineLevels(text: LineText, words: KnownWords): (KnownLevel | 0 | null)[] {
  const out: (KnownLevel | 0 | null)[] = []
  let tied = false
  text.tokens.forEach((t, i) => {
    tied = goesOn(t, text.tokens[i - 1], tied)
    out.push(tied ? out[i - 1] : !small(t) && t.moraCount && WORD.test(t.surface) && !NUMBER.test(t.surface) ? findLevel(words, formsOf(t))?.level ?? 0 : null)
  })
  return out
}

export type KnownMark = 'new' | 'learning' | 'young' | 'known'
/** What is drawn under a word; nothing for one that is known well, unless that is asked for. */
export const markOf = (level: KnownLevel | 0 | null, all: boolean): KnownMark | undefined =>
  level === null || level === -1 ? undefined : level === 0 || level === 1 ? 'new' : level === 2 ? 'learning' : level < 5 ? 'young' : all ? 'known' : undefined

export const LEVEL_NAMES: Record<KnownLevel, string> = { [-1]: 'Ignored', 1: 'Unknown', 2: 'Learning', 3: 'Graduated', 4: 'Young', 5: 'Mature' }
export const SOURCE_NAMES: Record<KnownSource, string> = { own: 'marked by you', asb: 'from asbplayer', anki: 'from Anki' }
