import type { BookSource } from '@shared/types'
import type { NewBook } from '@shared/books'
import { epubToBook } from './epub'
import { htmlToBook } from './html'
import { textToBook } from './text'

export { textToBook } from './text'

export interface Made { book: NewBook; /** what the learner should look at before it is added */ doubt: { encoding: boolean; page: boolean } }
type Source = Exclude<BookSource, { kind: 'error' }>

/** Whether a text looks as if it was read with the wrong encoding. */
export function garbled(text: string, encoding: string): boolean {
  const part = text.slice(0, 50_000)
  const count = (re: RegExp): number => (part.match(re) ?? []).length
  if (count(/\ufffd/g) > 2) return true
  if (encoding === 'utf-8') return false
  const letters = count(/[^\x00-\x7f]/g)
  // Japanese is about half kana; a wrong guess has few of them, or the narrow ones.
  return letters > 0 && (count(/[ぁ-んァ-ヶー]/g) / letters < 0.15 || count(/[\uff61-\uff9f\u0080-\u009f\ue000-\uf8ff]/g) / letters > 0.05)
}

export async function makeBook(source: Source, how: { text?: string; wholePage?: boolean } = {}): Promise<Made> {
  if (source.kind === 'epub') return { book: await epubToBook(source), doubt: { encoding: false, page: false } }
  const text = how.text ?? source.text
  const name = source.name.replace(/\.[a-z\d]{1,5}$/i, '')
  const encoding = garbled(text, source.encoding)
  if (source.kind === 'text') return { book: textToBook(text, name), doubt: { encoding, page: false } }
  const { book, sure } = htmlToBook(text, name, how.wholePage)
  return { book, doubt: { encoding, page: !sure } }
}
