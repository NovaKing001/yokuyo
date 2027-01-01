import type { LineText, OpensAt } from '@shared/types'
import { isWord } from './known'

interface Word { word: string; whole?: boolean; of?: string }
interface Place extends Word { from: number; to: number; about?: { words: Place[]; only: boolean } }
/** Which of the words at one place are opened, in their order. `has`: whether the built-in dictionary has it, `bare`: only its accent, `own`: what the added dictionaries have. For the pop-up and for the status on the line, which have to agree. */
export function opened<T extends Word>(list: T[], has: (s: T) => boolean, bare: (s: T) => boolean, own: ReadonlySet<string>): T[] {
  // As in Yomitan, 駆け回れる opens 駆け回る. Only a form that a dictionary explains by itself, such as 書ける in some, comes first.
  const bases = new Set(list.filter((s) => s.of && (has(s) || own.has(s.word))).map((s) => s.of))
  const forms = new Set(list.filter((s) => s.whole && bases.has(s.word) && bare(s) && !own.has(s.word)).map((s) => s.word))
  return list.filter((s) => !forms.has(s.word) && !(s.of && !bases.has(s.of)) && (has(s) || own.has(s.word) || (s.whole && isWord(s.word))))
    .map((s) => (s.of && !forms.has(s.of) ? { ...s, of: undefined } : s))
}
/** The words that an added dictionary has to be asked about; the word itself goes first, as only so many can be asked for at once. */
export const toAsk = <T extends Word & { about?: { words: T[] } }>(list: T[], has: (s: T) => boolean, bare: (s: T) => boolean): string[] =>
  [...new Set([...list, ...list.flatMap((s) => s.about?.words ?? [])].filter((s) => !has(s) || (s.whole && bare(s))).sort((a, b) => +!!b.whole - +!!a.whole).map((s) => s.word))]

/** The spellings that share the status of a word: as its entry has it, and as it stands in the text. When the entry is only a guess at what the kana mean, the kana alone. */
export function sharedForms({ word, of }: Word, entry: { word: string; also?: string[]; guess?: boolean }, follow: boolean): string[] {
  // 駆け回れる goes first: a status that only it had before still shows, until the word gets one.
  const form = of ? [of] : []
  if (of && !follow) return form
  return [...new Set([...form, ...(entry.guess ? [word] : [entry.word, word, ...(entry.also ?? [])])])]
}
/** The word just as the text has it, 食べた, when that is another form of it. Short kana could be anything, so they get no status alone. */
export function exactIn(text: string, word: string, forms: string[]): string | undefined {
  const own = text.replace(/\s/g, '').normalize('NFKC')
  return own !== word && !forms.includes(own) && (own.length > 3 || /[\p{Script=Han}々]/u.test(own)) ? own : undefined
}

/** `phrase`: several tokens of the line, opened as one. `only`: a word with particles and endings, 自分で, which is that word. `then`: what the phrase takes its status from as long as it has none */
export interface Opened { from: number; to: number; word: string; phrase: boolean; only?: boolean; forms: string[]; exact?: string; then?: Opened }
/** How a dictionary of the app writes a word, and what it knows of it. */
export interface Look<T> { has(s: T): boolean; bare(s: T): boolean; entry(s: T): { word: string; also?: string[]; guess?: boolean } | undefined; own: ReadonlySet<string>; /** Forms such as 書ける go with their word */ follow: boolean }
/** The first of these words as it is opened, with what it follows. `list`: as opened() leaves it */
export function asOpened<T extends Place & { about?: { words: T[]; only: boolean } }>(text: string, [s, ...rest]: T[], look: Look<T>): Opened | null {
  if (!s) return null
  const forms = sharedForms(s, look.entry(s) ?? { word: s.word }, look.follow)
  const out: Opened = { from: s.from, to: s.to, word: s.word, phrase: !!s.about, forms, exact: exactIn(text.slice(s.from, s.to), s.word, forms) }
  if (!s.about) return out
  // A shorter phrase in it may have a status: 思いのまま in 思いのままだ. For 自分で only 自分 counts.
  const inside = s.about.only ? [] : rest.filter((r) => r.about && r.from >= s.from && r.to <= s.to)
  const then = asOpened(text, inside.length ? inside : opened(s.about.words, look.has, look.bare, look.own), look)
  return { ...out, ...(s.about.only ? { only: true } : {}), ...(then ? { then } : {}) }
}
export const hasEntry = (s: OpensAt): boolean => !!s.entry
export const isBare = (s: OpensAt): boolean => !s.entry || !!s.entry.bare
/** What the pop-up opens first at each token. */
export function firstOf(line: LineText, list: OpensAt[][], own: ReadonlySet<string>, follow: boolean): (Opened | null)[] {
  const text = line.tokens.map((t) => t.surface).join('')
  const look: Look<OpensAt> = { has: hasEntry, bare: isBare, entry: (s) => s.entry, own, follow }
  return list.map((at) => asOpened(text, opened(at, hasEntry, isBare, own), look))
}
