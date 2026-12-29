import type { Ref } from 'react'
import type { Book, BookFurigana, BookPlace } from '@shared/books'
import type { LineText } from '@shared/types'
import type { Chapters } from './chapters'
import type { BlockActions } from './Block'
import type { Dress } from './dress'
import type { Shape } from './text'

/** What is on the page. */
export interface Spot {
  /** the place to come back to: stays the same while only the look of the page changes */
  at: BookPlace
  from: BookPlace
  /** where the next page begins; null at the end of a chapter */
  to: BookPlace | null
  /** nothing comes after it */
  last: boolean
}
/** What pages and scrolling have in common, for the bar and the shortcuts. */
export interface View {
  turn(step: 1 | -1): void
  go(place: BookPlace): void
}
export interface ViewProps {
  ref: Ref<View>
  book: Book
  chapters: Chapters
  shape: Shape
  dress: Dress
  /** pages fade in */
  fade: boolean
  furigana: BookFurigana
  start: BookPlace
  act: Omit<BlockActions, 'read' | 'moved'>
  onSpot(s: Spot): void
  /** the analyzed text of a block, by `chapter:block` */
  lines: Map<string, LineText>
}
/** A place that exists in this book, whatever a file or a link says. */
export function realPlace(book: Book, p: BookPlace | undefined): BookPlace {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0)
  return p && n(p.chapter) < book.chars.length ? { chapter: n(p.chapter), block: n(p.block), at: n(p.at) } : { chapter: 0, block: 0, at: 0 }
}
