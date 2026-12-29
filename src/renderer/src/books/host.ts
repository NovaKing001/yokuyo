import { useEffect } from 'react'
import type { Book } from '@shared/books'
import type { AnkiWord } from '@shared/types'
import { mine } from '@/anki/mine'
import { lineAt } from '@/popup/point'
import { pointer, underPointer } from '@/popup/pointer'
import { setHost, usePopup, type Line } from '@/popup/store'
import { useApp } from '@/store/app'
import { bookRequest } from './card'
import { hearSentence, practiceSentence, saveFromBook, type Said } from './speak'

export { markOpenWordAs } from '@/popup/PopupLayer'

/** What the reader tells about itself, so that the pop-up, Anki, the review and the voice work in it. */
export interface ReaderPage {
  book: Book
  /** the sentence at a place in the text of a block that is on the page. Block elements carry data-scan="hover" and data-scan-cue="chapter:block",
   *  and their text (without rt) is exactly blockText */
  sentenceAt(chapter: number, block: number, at: number): Said | null
}
interface BookLine extends Line { said: Said }
/** Sentences to either side that can be taken into a card. */
const AROUND = 6

let page: ReaderPage | null = null

const lineOf = (said: Said): BookLine => ({ id: `${said.chapter}:${said.block}:${said.from}`, text: said.text, from: said.from, said })
const find = (id: string, at: number): BookLine | undefined => {
  const [chapter, block] = id.split(':').map(Number)
  const said = page?.sentenceAt(chapter, block, at)
  return said ? lineOf(said) : undefined
}
async function card({ sentenceAt, book }: ReaderPage, s: Said, word?: AnkiWord, check?: boolean): Promise<void> {
  try {
    const cues = [lineOf(s)]
    let index = 0
    for (let x: Said | null = s; index < AROUND && x && x.from > 0;) if ((x = sentenceAt(s.chapter, s.block, x.from - 1))) { cues.unshift(lineOf(x)); index++ }
    for (let x: Said | null = s, n = 0; n < AROUND && x; n++) if ((x = sentenceAt(s.chapter, s.block, x.to))) cues.push(lineOf(x))
    if (!useApp.getState().voice) await useApp.getState().refreshVoice()
    await mine({ request: await bookRequest(book, s, word), cues, index }, check)
  } catch (e) { useApp.getState().fail(e) }
}

/** Makes the reader the host of the pop-up while it is open. */
export function useBookHost(own: ReaderPage | null): void {
  useEffect(() => {
    if (!own) return
    page = own
    const { book } = own
    const away = setHost<BookLine>({
      cue: find,
      card: ({ word, cue, check }) => card(own, cue.said, word, check),
      save: ({ card: name, cue, at }) => saveFromBook(book, cue.said, name, at),
      hear: (cue) => hearSentence(book, cue.said),
      practice: (cue) => practiceSentence(book, cue.said),
    })
    return () => {
      away()
      if (page === own) page = null
    }
  }, [own])
}
/** The sentence with the open word, else the one under the pointer, else null. */
export function currentSentence(): Said | null {
  if (!page) return null
  // A word met inside a definition still belongs to the sentence that led there.
  const open = usePopup.getState().stack.find((o) => o.cue)?.cue as BookLine | undefined
  if (open) return open.said
  const { x, y } = pointer
  const at = x < 0 ? null : lineAt(x, y, underPointer())
  return (at && find(at.id, at.at)?.said) ?? null
}
/** Makes a card for a sentence without a word, as `ankiCard` does in Watch when none is open. */
export async function sendSentence(s: Said, check?: boolean): Promise<void> {
  if (page) await card(page, s, undefined, check)
}
