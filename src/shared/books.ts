/** Books, as Yokuyo keeps them. Nothing of a book's own HTML, styles or scripts is stored or shown: every format becomes these
 *  plain parts, and the page draws them itself. */

/** A stretch of text, or a character that the book has as a small picture. */
export type BookRun = string | BookText | BookSign
export interface BookText {
  text: string
  /** furigana printed in the book */
  ruby?: string
  /** 縦中横: a few characters side by side in vertical text */
  tcy?: true
  /** 傍点, dots beside the text */
  dots?: true
  bold?: true
  /** leads to another place in the book, or to a web page */
  to?: BookPlace | string
}
/** `alt`: what it stands for, when the book says so */
export interface BookSign { sign: string; alt: string }
export type BookBlock =
  | { type: 'p'; runs: BookRun[]; /** in characters, without the usual one at the start of a paragraph */ indent?: number; align?: 'center' | 'end' }
  | { type: 'h'; level: 1 | 2 | 3; runs: BookRun[] }
  /** `image`: a name for `bookImage`. full: gets a page of its own. Sizes in pixels */
  | { type: 'image'; image: string; alt: string; width?: number; height?: number; full?: true; caption?: BookRun[] }
  /** a line between two parts of a text */
  | { type: 'rule' }
  /** what comes next begins on a new page */
  | { type: 'break' }
export interface BookChapter { blocks: BookBlock[] }

/** at: characters into the text of the block (see `blockText`). Survives other fonts and window sizes, unlike a page number. */
export interface BookPlace { chapter: number; block: number; at: number }
export interface BookMark { place: BookPlace; /** the text there */ text: string; at: number }
export type BookKind = 'epub' | 'html' | 'text' | 'paste'
/** What the library knows about a book without opening it. */
export interface Book {
  id: string
  title: string
  author: string
  kind: BookKind
  /** a name for `bookImage` */
  cover?: string
  addedAt: number
  openedAt?: number
  /** where the reader stopped, and how far that is, 0..1 by characters */
  place?: BookPlace
  progress: number
  finished?: boolean
  marks: BookMark[]
  contents: { title: string; level: number; place: BookPlace }[]
  /** characters in each chapter, for how far a place is. Counted like `blockText` */
  chars: number[]
}
export type BookPatch = Partial<Pick<Book, 'title' | 'author' | 'openedAt' | 'place' | 'progress' | 'finished' | 'marks'>>
/** What an importer hands over to be stored. Images are named by the importer; src/main/books checks everything again. */
export type NewBook = Pick<Book, 'title' | 'author' | 'kind' | 'contents'> & { chapters: BookChapter[]; cover?: string }

/** The words of a book, counted once: [as it stands in the text, dictionary form or '', how often, kind].
 *  Levels are never stored here, because they change. */
export interface BookWords { version: number; words: [surface: string, form: string, count: number, kind: BookWordKind][] }
/** 0 a word that counts, 1 a grammar word such as の or よう, 2 a name, 3 a number */
export type BookWordKind = 0 | 1 | 2 | 3

export type BookFlow = 'pages' | 'scroll'
export type BookDirection = 'vertical' | 'horizontal'
/** printed: as in the book; unknown: only on words that aren't well known; point: while the pointer is on the word */
export type BookFurigana = 'printed' | 'all' | 'unknown' | 'point' | 'none'

/** How much a page holds: as much as fits, or a number of something. A phrase ends at a comma, a sentence at a full stop */
export type BookPage = 'full' | 'words' | 'phrases' | 'sentences' | 'paragraphs'
/** Zen Maru Gothic, Zen Old Mincho, the usual gothic of the system, or one that the reader names */
export type BookFont = 'round' | 'mincho' | 'gothic' | 'own'
export type BookFoot = 'book' | 'chapter' | 'none'

/** stands for a sign that has no single character of its own */
export const SIGN = '〓'
export const runText = (r: BookRun): string => (typeof r === 'string' ? r : 'sign' in r ? ([...r.alt].length === 1 ? r.alt : SIGN) : r.text)
/** The text of a block without furigana. Every offset into a book counts in this. */
export const blockText = (b: BookBlock): string => ('runs' in b ? b.runs.map(runText).join('') : '')
export const chapterChars = (c: BookChapter): number => c.blocks.reduce((n, b) => n + blockText(b).length, 0)
/** For <img>: a picture of a book. */
export const bookImage = (bookId: string, name: string): string => `media://book/${bookId}/${encodeURIComponent(name)}`

/** One sentence in a block, by offsets into its text. */
export interface BookSentence { chapter: number; block: number; from: number; to: number; text: string }
