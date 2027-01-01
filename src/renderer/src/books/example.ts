import type { Book, BookPlace } from '@shared/books'
import type { LineText } from '@shared/types'
import { engine } from '@/lib/engine'
import { wordHeads } from '@/lib/known'
import { sentencesOf } from './card'
import type { NewWord } from './count'
import { trimmed, type Said } from './speak'

/** Chapters that are looked through, and sentences in each that are taken apart. */
const CHAPTERS = 3
const TRIES = 6
/** Characters of a sentence that says enough and is still quick to read. */
const GOOD = [12, 60]
/** How far a sentence is from a good length. */
export const off = (n: number) => Math.max(0, GOOD[0] - n, n - GOOD[1])

/** Where a word stands in a text with its endings, by its dictionary form, or by one of several. */
export function findForm(line: LineText, form: string | string[]): [number, number] | null {
  const forms = [form].flat()
  const heads = wordHeads(line)
  let at = 0
  let from = -1
  let head = -1
  for (let i = 0; i < line.tokens.length; i++) {
    const t = line.tokens[i]
    if (from >= 0 && heads[i] !== head) return [from, at]
    if (from < 0 && heads[i] === i && forms.includes(t.dictionaryForm || t.surface)) { from = at; head = i }
    at += t.surface.length
  }
  return from < 0 ? null : [from, at]
}
export interface Example { said: Said; line: LineText; /** the word, by its place in `said.text` */ at: [number, number] }
/** Whether a sentence comes before the place where the reader stopped. */
export const isBefore = (s: Pick<Said, 'chapter' | 'block' | 'from'>, p?: BookPlace) => !p || s.chapter < p.chapter || (s.chapter === p.chapter && (s.block < p.block || (s.block === p.block && s.from < p.at)))

/** Sentences of the book with this word, those of a good length first. `most`: with 1, it is enough to find a good one. `upTo`: only what comes before it. */
export async function examplesOf(book: Pick<Book, 'id'>, { form, forms, surface }: Pick<NewWord, 'form' | 'surface'> & { forms?: string[] }, most = 1, upTo?: BookPlace): Promise<Example[]> {
  const places = (await window.yokuyo.books.search(book.id, surface)).filter((p) => isBefore({ chapter: p.place.chapter, block: p.place.block, from: p.place.at }, upTo))
  const wide = (e?: Example) => (e ? off(e.said.text.trim().length) : Infinity)
  const out: Example[] = []
  const seen = new Set<string>()
  for (const chapter of [...new Set(places.map((p) => p.place.chapter))].slice(0, CHAPTERS)) {
    const { blocks } = await window.yokuyo.books.chapter(book.id, chapter)
    const found = [...new Set(places.filter((p) => p.place.chapter === chapter).map((p) => p.place.block))].flatMap((b) => (blocks[b] ? sentencesOf(blocks[b], { chapter, block: b }) : []))
      .filter((s) => s.text.includes(surface) && isBefore(s, upTo)).sort((a, b) => off(a.text.trim().length) - off(b.text.trim().length))
    for (const said of found.slice(0, TRIES)) {
      if (most === 1 && wide(out[0]) <= off(said.text.trim().length)) break
      const { text, lead } = trimmed(said)
      if (seen.has(text)) continue
      seen.add(text)
      const line = await engine.analyzeText(text)
      // The same characters may be part of another word.
      const at = findForm(line, forms ?? form)
      if (at) out.push({ said, line, at: [at[0] + lead, at[1] + lead] })
      out.sort((a, b) => wide(a) - wide(b))
    }
    if (out.length >= most && !wide(out[most - 1])) break
  }
  return out.slice(0, most)
}

/** The same from sentences that were found before, in the order they are given. */
export async function examplesAt(book: Pick<Book, 'id'>, forms: string[], places: Pick<Said, 'chapter' | 'block' | 'from'>[], most: number): Promise<Example[]> {
  const chapters = new Map<number, Awaited<ReturnType<typeof window.yokuyo.books.chapter>>['blocks']>()
  const out: Example[] = []
  const seen = new Set<string>()
  for (const { chapter, block, from } of places) {
    if (!chapters.has(chapter)) chapters.set(chapter, (await window.yokuyo.books.chapter(book.id, chapter)).blocks)
    const b = chapters.get(chapter)![block]
    const said = b && sentencesOf(b, { chapter, block }).find((s) => s.from === from)
    if (!said) continue
    const { text, lead } = trimmed(said)
    if (seen.has(text)) continue
    seen.add(text)
    const line = await engine.analyzeText(text)
    const at = findForm(line, forms)
    if (at && out.push({ said, line, at: [at[0] + lead, at[1] + lead] }) >= most) break
  }
  return out
}
