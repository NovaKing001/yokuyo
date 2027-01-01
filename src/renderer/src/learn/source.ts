import type { Book, BookWords } from '@shared/books'
import type { AnkiRequest, AnkiWord, Cue, KnownLevel, LineText } from '@shared/types'
import { bookRequest } from '@/books/card'
import { countUpTo, countWords, savedWords, VERSION, wordList, type NewWord } from '@/books/count'
import { examplesAt, examplesOf, findForm, isBefore, off } from '@/books/example'
import { sentencesOf } from '@/books/card'
import { trimmed, type Said } from '@/books/speak'
import { useKnownWords } from '@/known/marks'
import { missingIn } from '@/known/missing'
import { BATCH } from '@/books/analyze'
import { engine } from '@/lib/engine'
import { ankiFurigana } from '@/lib/kana'
import { wordHeads } from '@/lib/known'
import { lineReadings } from '@/lib/readings'
import { scanLine, type Scanned } from './alone'

/** A sentence that can go on the card of a word. */
export interface Example { text: string; /** the word in it */ at: [number, number]; translation?: string; /** where a video says it */ time?: { start: number; end: number }; request: (word: AnkiWord) => Promise<AnkiRequest> }
/** Where words to learn come from: a video, or a book. */
export interface WordSource {
  kind: 'video' | 'book'
  /** Every word with how often it comes. null when it was stopped, or isn't counted yet. `step`: how far it is; false stops it */
  words(step: (done: number) => boolean): Promise<BookWords | null>
  /** Every sentence with the statuses of its words, these at most. null when it was stopped. */
  scan(levels: KnownLevel[], step: (done: number) => boolean): Promise<Scanned[] | null>
  /** Sentences with this word, the best one first. `among`: only these */
  examples(word: NewWord, most: number, among?: Scanned[]): Promise<Example[]>
}

/** Between two batches, in ms, so that the line that is said now needn't wait. */
const PAUSE = 30
/** Lines with a word that are looked at for its sentences. */
const TRIES = 40

/** Takes sentences apart in batches, with the statuses of their words. */
async function scanAll<P>(list: { size: number; place: P; read: () => Promise<LineText> }[], levels: KnownLevel[], step: (done: number) => boolean): Promise<Scanned<P>[] | null> {
  const out: Scanned<P>[] = []
  for (let from = 0; from < list.length;) {
    if (!step(from / list.length)) return null
    let to = from
    for (let n = 0; to < list.length && (to === from || n + list[to].size <= BATCH); to++) n += list[to].size
    const some = list.slice(from, to)
    const lines = await Promise.all(some.map((s) => s.read()))
    const missing = await missingIn(lines)
    const { words } = useKnownWords.getState()
    if (!words) return null
    lines.forEach((l, i) => out.push(scanLine(l, words, levels, some[i].place, missing)))
    from = to
    await new Promise((r) => setTimeout(r, PAUSE))
  }
  return out
}

/** A subtitle as one sentence. The card has nothing between its lines; to tell the words apart, there is a space. */
export function oneSentence(text: string): { read: string; said: string; /** a place in `read`, in `said` */ place: (at: number) => number } {
  const parts = text.trim().split(/\s*\n\s*/)
  const gaps: number[] = []
  let n = 0
  for (const p of parts.slice(0, -1)) { n += p.length; gaps.push(n); n++ }
  return { read: parts.join(' '), said: parts.join(''), place: (at) => at - gaps.filter((g) => g < at).length }
}

export function videoSource(mediaId: string, cues: Cue[], translationFor: (cue: Cue) => string): WordSource {
  /** by dictionary form, the lines that have it */
  let where = new Map<string, number[]>()
  let counted: BookWords | null = null
  const read = (cue: Cue, aside = false): Promise<LineText> => engine.analyzeText(oneSentence(cue.text).read, aside, lineReadings(cue))
  return {
    kind: 'video',
    async words(step) {
      if (counted) return counted
      const counts = new Map<string, number>()
      const found = new Map<string, number[]>()
      for (let from = 0; from < cues.length;) {
        if (!step(from / cues.length)) return null
        let to = from
        for (let n = 0; to < cues.length && (to === from || n + cues[to].text.length <= BATCH); to++) n += cues[to].text.length
        const lines = await Promise.all(cues.slice(from, to).map((c) => (c.text.trim() ? read(c, true) : null)))
        lines.forEach((line, i) => {
          if (!line) return
          countWords(line, counts)
          wordHeads(line).forEach((h, k) => {
            if (h !== k) return
            const form = line.tokens[k].dictionaryForm || line.tokens[k].surface
            const at = found.get(form)
            if (!at) found.set(form, [from + i]); else if (at.at(-1) !== from + i) at.push(from + i)
          })
        })
        from = to
        await new Promise((r) => setTimeout(r, PAUSE))
      }
      where = found
      return (counted = { version: VERSION, words: wordList(counts) })
    },
    scan: (levels, step) => scanAll(cues.flatMap((c, i) => (c.text.trim() ? [{ size: c.text.length, place: i, read: () => read(c, true) }] : [])), levels, step),
    async examples(word, most, among) {
      const size = (c: Cue) => off(oneSentence(c.text).said.length)
      const lines = (among ? among.map((s) => s.place as number) : [...new Set(word.forms.flatMap((f) => where.get(f) ?? []))]).sort((a, b) => a - b).map((i) => cues[i]).sort((a, b) => size(a) - size(b))
      const out: Example[] = []
      const seen = new Set<string>()
      for (const cue of lines.slice(0, TRIES)) {
        const { said, place } = oneSentence(cue.text)
        if (seen.has(said)) continue
        seen.add(said)
        const line = await read(cue)
        const at = findForm(line, word.forms)
        if (!at) continue
        const translation = translationFor(cue) || undefined
        out.push({
          text: said, at: [place(at[0]), place(at[1])], translation, time: { start: cue.start, end: cue.end },
          request: async (w) => ({ mode: 'new', mediaId, start: cue.start, end: cue.end, sentence: said, sentenceFurigana: ankiFurigana(line), translation, word: w }),
        })
        if (out.length >= most) break
      }
      return out
    },
  }
}

/** `read`: only what comes before the place where the reader stopped. */
export function bookSource(book: Book, read: boolean): WordSource {
  const upTo = read ? book.place : undefined
  let counted: BookWords | null = null
  return {
    kind: 'book',
    words: async (step) => (counted ??= upTo ? await countUpTo(book.id, upTo, step) : await savedWords(book.id)),
    async scan(levels, step) {
      const list: { size: number; place: Pick<Said, 'chapter' | 'block' | 'from'>; read: () => Promise<LineText> }[] = []
      for (let chapter = 0; chapter <= (upTo?.chapter ?? book.chars.length - 1); chapter++) {
        if (!step(0)) return null
        const { blocks } = await window.yokuyo.books.chapter(book.id, chapter)
        for (const s of blocks.flatMap((b, block) => sentencesOf(b, { chapter, block }))) {
          const { text } = trimmed(s)
          if (text && isBefore(s, upTo)) list.push({ size: text.length, place: { chapter, block: s.block, from: s.from }, read: () => engine.analyzeText(text, true) })
        }
      }
      return scanAll(list, levels, step)
    },
    examples: async (word, most, among) => (await (among ? examplesAt(book, word.forms, [...among].sort((a, b) => off(a.size) - off(b.size)).slice(0, TRIES).map((s) => s.place as Said), most) : examplesOf(book, word, most, upTo))).map(({ said, line, at }) => {
      const lead = said.text.length - said.text.trimStart().length
      return { text: said.text.trim(), at: [at[0] - lead, at[1] - lead], request: (w) => bookRequest(book, said, { ...w, at }, line) }
    }),
  }
}
