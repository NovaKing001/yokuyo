import { useState } from 'react'
import { bookImage, type Book } from '@shared/books'

const COLORS = 7
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/

/** The cover of a book, or one made of its title when it has none. Sized by its container's width. */
export function Cover({ book }: { book: Pick<Book, 'id' | 'title' | 'author' | 'cover'> }) {
  const [broken, setBroken] = useState(false)
  if (book.cover && !broken) return <span className="cover is-picture"><img src={bookImage(book.id, book.cover)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /></span>
  // Always the same color for the same book.
  let h = 2166136261
  for (const c of book.title + book.author) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  h ^= h >>> 15
  const n = [...book.title].length
  const upright = JAPANESE.test(book.title)
  return (
    <span className={`cover ${upright ? '' : 'is-flat'} ${n > (upright ? 24 : 40) ? 'is-long' : n > (upright ? 6 : 16) ? 'is-middle' : ''}`} style={{ background: `var(--cover-${((h >>> 0) % COLORS) + 1})` }} aria-hidden>
      <b lang="ja">{book.title}</b>{book.author && <small lang="ja">{book.author}</small>}
    </span>
  )
}
