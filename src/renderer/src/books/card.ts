import { blockText, runText, type Book, type BookBlock, type BookSentence } from '@shared/books'
import type { AnkiBookRequest, AnkiWord, LineText } from '@shared/types'
import { splitSentences } from '@shared/sentences'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'
import { bookFurigana, spokenText } from './spoken'
import { trimmed, type Said } from './speak'

/** The sentences of a block, with the readings that the book prints. */
export function sentencesOf(block: BookBlock, place: Pick<BookSentence, 'chapter' | 'block'>): Said[] {
  if (!('runs' in block)) return []
  const text = blockText(block)
  const kana: Said['kana'] = []
  let at = 0
  for (const r of block.runs) {
    const from = at
    at += runText(r).length
    if (typeof r !== 'string' && 'ruby' in r && r.ruby) kana.push({ from, to: at, ruby: r.ruby })
  }
  return splitSentences(text).map(({ from, to }) => ({ ...place, from, to, text: text.slice(from, to), kana: kana.filter((k) => k.from >= from && k.to <= to) }))
}
/** The heading that a place comes under. */
export const chapterName = ({ contents }: Pick<Book, 'contents'>, s: Pick<BookSentence, 'chapter' | 'block' | 'from'>): string | undefined =>
  contents.filter(({ place: p }) => p.chapter < s.chapter || (p.chapter === s.chapter && (p.block < s.block || (p.block === s.block && p.at <= s.from)))).at(-1)?.title

/** A card about a sentence of a book, and a word in it. `word.at`: by its place in `s.text`. */
export async function bookRequest(book: Pick<Book, 'title' | 'contents'>, s: Said, word?: AnkiWord, line?: LineText): Promise<AnkiBookRequest> {
  const { text, lead, kana } = trimmed(s)
  // Without the readings it is still a good card.
  const read = line?.text === text ? line : await engine.analyzeText(text).catch(() => null)
  const voice = useApp.getState().voice?.installed
  const spoken = voice ? await spokenText({ text, kana }).catch(() => text) : text
  return {
    mode: 'new', sentence: text, sentenceFurigana: read ? bookFurigana(read, kana) : undefined,
    book: { title: book.title, chapter: chapterName(book, s), ...(spoken === text ? {} : { spoken }) },
    ...(word ? { word: { ...word, at: word.at && [word.at[0] - lead, word.at[1] - lead] } } : {}),
  }
}
