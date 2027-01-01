import { isSpokenTe, isTeNai, isVerbEnding } from '@engine/text/endings'
import { toHira } from '@engine/text/kana'
import { DEEPEST, parentIn, parentsOf, usualParent, type Parent } from '@shared/parents'
import type { Opened } from './opens'
import type { KnownLevel, KnownWords, LineText, TextToken } from '@shared/types'

export type KnownSource = 'own' | 'list' | 'asb' | 'anki'
export interface Found { level: KnownLevel; source: KnownSource; /** the parent that it comes from */ via?: string }

const get = (r: Record<string, KnownLevel>, w: string): KnownLevel | undefined => (Object.hasOwn(r, w) ? r[w] : undefined)

const plainForms = (forms: string[]): string[] => [...new Set(forms.map((f) => f.normalize('NFKC')))]
const KANA_ONLY = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u
/** The word that this one takes its status from as long as it has none of its own. */
export const parentOf = (words: KnownWords, forms: string[]): Parent | null => (words.follow === false ? null : parentIn(words.parents ?? {}, plainForms(forms)))
/** The word at the top, for what should happen once for all that follow it; undefined for a word that follows none. */
export const rootOf = (words: KnownWords, forms: string[]): string | undefined => (words.follow === false ? undefined : parentsOf(words.parents ?? {}, plainForms(forms)).at(-1))

/** A phrase put together from neighboring words. `grammar`: there is only one word in it, and the rest is endings and particles, as in されるの. */
export type Phrase = 'words' | 'grammar'
/** `forms`: how the word is written, the way it stands in the text first. `phrase`: put together from neighbouring words, so kana may only look like a word.
 *  What was marked by hand counts first, then a parent chosen by hand, then lists, asbplayer and Anki, then the parent that a word has by itself. */
export function findLevel(words: KnownWords, forms: string[], phrase?: Phrase, deep = 0): Found | null {
  const list = plainForms(forms)
  const last = list.at(-1)
  // Written in kana here, with kanji on the card
  const kanji = !phrase && last && words.kana && KANA_ONLY.test(last) ? words.kana[toHira(last)] : undefined
  if (Array.isArray(kanji)) list.push(...kanji)
  // asbplayer cuts pieces such as されるの and saves them like words. The pop-up opens する there, so the line shows the status of する as well.
  const real = !phrase ? list : list.filter((f) => (phrase === 'words' && !KANA_ONLY.test(f)) || words.real?.has(f))
  const look = (source: KnownSource, ...maps: Record<string, KnownLevel>[]): Found | null => {
    for (const map of maps) for (const f of source === 'own' ? list : real) { const level = get(map, f); if (level !== undefined) return { level, source } }
    return null
  }
  const parent = parentOf(words, forms)
  const above = (): Found | null => { const f = parent && deep < DEEPEST ? findLevel(words, [parent.word], phrase, deep + 1) : null; return f && { ...f, via: parent!.word } }
  return look('own', words.own) ?? (parent?.chosen ? above() : null) ?? look('list', words.list ?? {}) ?? look('asb', words.asb, words.asbBase) ?? look('anki', words.anki) ?? (parent && !parent.chosen ? above() : null)
}

/** The level of a word in a text, as [the way it stands there, its dictionary form]. asbplayer may have 強く and 強い apart; the pop-up opens 強い, so that one counts. */
export function wordLevel(words: KnownWords, forms: string[]): Found | null {
  const found = findLevel(words, forms)
  return (found?.source === 'asb' || found?.source === 'list') && forms.length > 1 ? findLevel(words, forms.slice(-1)) ?? found : found
}

/** Whether another word explains it, so that it isn't missing when no dictionary has it. */
export const hasBase = (words: KnownWords, forms: string[]): boolean => !!parentOf(words, forms) || plainForms(forms).some(usualParent)
export const formsOf = (t: TextToken): string[] => (t.dictionaryForm ? [t.surface, t.dictionaryForm] : [t.surface])
/** Particles are not words to learn. */
const small = (t: TextToken): boolean => t.pos === '助詞' || t.pos === '助動詞'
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
export function phrases<T>({ tokens }: LineText, find: (forms: string[], phrase: Phrase) => T | null | undefined, heads: number[]): { from: number; to: number; hit: T }[] {
  const found: { from: number; to: number; hit: T }[] = []
  tokens.forEach((first, a) => {
    if (small(first) || !JAPANESE.test(first.surface)) return
    let before = first.surface, phrase: Phrase = 'grammar'
    for (let b = a + 1; b < tokens.length && b < a + LONGEST && JAPANESE.test(tokens[b].surface); b++) {
      const base = usualParent(tokens[b].dictionaryForm ?? tokens[b].surface) // 引き起こせる is cut in two, and belongs to 引き起こす
      const forms = [...formsOf(tokens[b]), ...(base ? [base] : [])].map((f) => before + f).filter((f) => f.length > 3 || KANJI.test(f))
      before += tokens[b].surface
      if (!small(tokens[b]) && tokens[b].kind !== 'grammar' && !(heads[b] >= a && heads[b] < b)) phrase = 'words'
      const hit = forms.length ? find(forms, phrase) : null
      if (!hit) continue
      let to = b
      while (to + 1 < tokens.length && heads[to + 1] >= a && heads[to + 1] <= to) to++ // with its endings
      found.push({ from: a, to, hit })
    }
  })
  return found.sort((x, y) => y.to - y.from - (x.to - x.from))
}
const NOTHING: KnownWords = { own: {}, asb: {}, asbBase: {}, anki: {} }
/** What the pop-up opens first at each token, once known/missing.ts has asked; null when that failed. Gone with the lines themselves. */
let openedAt = new WeakMap<LineText, (Opened | null)[] | null>()
export const openedIn = (line: LineText): (Opened | null)[] | null | undefined => openedAt.get(line)
export const keepOpened = (line: LineText, list: (Opened | null)[] | null): void => void openedAt.set(line, list)
export const forgetOpened = (): void => { openedAt = new WeakMap() }
/** The status that the pop-up shows for a word. */
const levelOf = (words: KnownWords, { exact, forms }: Opened): Found | null => findLevel(words, exact && Object.hasOwn(words.own, exact) ? [exact] : forms)

/** The level of each token of a line: 0 for a word never met, null for what isn't one. */
export function lineLevels(text: LineText, words: KnownWords, heads = wordHeads(text), /** no dictionary has it, so it counts as ignored */ missing?: (t: TextToken) => boolean): (KnownLevel | null)[] {
  const out: (KnownLevel | null)[] = []
  const opened = openedIn(text)
  heads.forEach((h, i) => {
    const t = text.tokens[i]
    // The line shows the status that the pop-up has for the word it opens here. Particles are nothing to learn, unless they are in a phrase.
    const o = opened?.[i]
    if (o && (h >= 0 || o.phrase)) {
      const level = levelOf(words, o)?.level
      if (level !== undefined) return out.push(level)
      if (o.phrase) return out.push(0)
      if (h !== i) return out.push(out[i - 1])
      return out.push((t.kind === 'cry' && words.skipCries) || missing?.(t) && !hasBase(words, formsOf(t)) ? -1 : 0)
    }
    if (h < 0) return out.push(null)
    if (h === i) return out.push(wordLevel(words, formsOf(t))?.level ?? ((t.kind === 'cry' && words.skipCries) || missing?.(t) && !hasBase(words, formsOf(t)) ? -1 : 0))
    // The する of 勉強する and the いる of ている go with the word before them, but the pop-up opens them as words of their own, so a level of their own shows.
    // られる is no word to learn, so only a mark made by hand shows on it. The てる of 見てる has none, whatever 照る has.
    const own = t.pos !== '動詞' || isSpokenTe(t, text.tokens[i - 1]) ? null : findLevel(isVerbEnding(t, text.tokens[i - 1]) ? { ...NOTHING, own: words.own } : words, [t.dictionaryForm ?? t.surface])
    out.push(own ? own.level : out[i - 1])
  })
  // Particles and です are nothing to learn, so only a mark made by hand shows on them, with their endings: でした.
  text.tokens.forEach((t, i) => {
    if (heads[i] >= 0 || opened?.[i]?.phrase || !small(t) || !isWord(t.surface)) return
    const own = findLevel({ ...NOTHING, own: words.own }, formsOf(t))
    if (own) out[i] = own.level
    else if (t.pos === '助動詞' && text.tokens[i - 1]?.pos === '助動詞' && heads[i - 1] < 0) out[i] = out[i - 1]
  })
  if (opened) return out
  const taken = new Set<number>()
  for (const { from, to, hit: { level } } of phrases(text, (forms, phrase) => findLevel(words, forms, phrase), heads)) {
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

export const SOURCE_NAMES: Record<KnownSource, string> = { own: 'Marked by you', list: 'From your list', asb: 'From asbplayer', anki: 'From Anki' }
