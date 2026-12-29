import { createElement, Fragment, memo, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { blockText, bookImage, type BookBlock, type BookFurigana, type BookPlace, type BookRun } from '@shared/books'
import type { LineText } from '@shared/types'
import { useReadText } from '@/books/words'
import { useApp } from '@/store/app'
import { layOut, type Bit, type Clip, type Stretch, type Unit } from './text'

export type Picture = Extract<BookBlock, { type: 'image' }>
/** What the blocks tell the page. The same object for as long as the book is open. */
export interface BlockActions {
  /** goes to a place that a link leads to */
  follow(to: BookPlace): void
  enlarge(p: Picture): void
  /** a text has been analyzed, which may have moved what comes after it. Also told with null, when it still has to be */
  read(chapter: number, block: number, line: LineText | null, moved: boolean): void
  /** something else changed its size */
  moved(): void
}
/** Room for a picture, in pixels. */
export interface Room { width: number; height: number }

const bit = (b: Bit, i: number, book: string): ReactNode => {
  // The character stays where the picture is, out of sight, so that the text can be counted, copied and looked up.
  const inside = b.sign ? <span className="rd-sign"><img src={bookImage(book, b.sign)} alt="" draggable={false} onError={(e) => e.currentTarget.parentElement!.classList.add('is-gone')} />{b.text}</span> : b.text
  const look = [b.tcy && 'rd-tcy', b.dots && 'rd-dots', b.bold && 'rd-bold'].filter(Boolean).join(' ')
  return look || b.mark ? <span key={i} className={look || undefined} data-known={b.mark}>{inside}</span> : b.sign ? <span key={i}>{inside}</span> : inside
}
const unit = (u: Unit, i: number, book: string, point: boolean): ReactNode => {
  const bits = u.bits.map((b, k) => bit(b, k, book))
  if (u.ruby === undefined && !u.hide) return u.bits.length === 1 && !i ? bits[0] : <span key={i}>{bits}</span>
  // While it only shows under the pointer it must not push the text apart.
  if (u.hide) return <span key={i} hidden>{bits}</span>
  return point && !u.always ? <span key={i} className="rd-point" data-ruby={u.ruby}>{bits}</span> : <ruby key={i}>{bits}<rt>{u.ruby}</rt></ruby>
}
function draw(stretches: Stretch[], book: string, point: boolean, follow: (to: BookPlace) => void): ReactNode {
  return stretches.map(({ to, pieces }, i) => {
    const inside = pieces.map((p, k) => {
      const units = p.units.map((u, n) => unit(u, n, book, point))
      return p.mark || p.units.length > 1 || p.units[0].ruby !== undefined ? <span key={k} hidden={p.units.every((u) => u.hide) || undefined} className="rd-word" data-known={p.mark}>{units}</span> : typeof units[0] === 'string' ? units[0] : <Fragment key={k}>{units[0]}</Fragment>
    })
    if (to === undefined) return pieces.length === 1 && typeof inside[0] === 'string' ? inside[0] : <span key={i}>{inside}</span>
    const open = () => { if (typeof to === 'string') window.yokuyo.openExternal(to).catch(useApp.getState().fail); else follow(to) }
    // The click is for the link, not for the pop-up dictionary.
    return <a key={i} href="#" draggable={false} data-web={typeof to === 'string' || undefined} onClick={(e) => { e.preventDefault(); e.stopPropagation(); open() }}>{inside}</a>
  })
}
/** Text without statuses, for what stands under a picture. */
const Plain = ({ runs, book, follow }: { runs: BookRun[]; book: string; follow: (to: BookPlace) => void }) => <>{draw(layOut(runs, 'printed'), book, false, follow)}</>

/** What of a text is on the page, in characters; all of it when this is left out. As two numbers, so that nothing is drawn again without need. */
interface Part { from?: number; to?: number }
function Text({ block, chapter, index, book, furigana, act, from, to }: Part & { block: Extract<BookBlock, { runs: BookRun[] }>; chapter: number; index: number; book: string; furigana: BookFurigana; act: BlockActions }) {
  const text = blockText(block)
  const read = useReadText(text)
  const { line, marks, hard, rules } = read
  const keep = useApp((s) => s.settings.bookKeepPrinted)
  const chosen = useApp((s) => furigana !== 'none' && Object.keys(s.settings.furiganaWords).length > 0)
  const stretches = useMemo(() => layOut(block.runs, furigana, { line, marks, hard, rules, keep }, from === undefined && to === undefined ? undefined : { from: from ?? 0, to: to ?? Infinity } satisfies Clip), [block, furigana, line, marks, hard, rules, keep, from, to])
  // Only the readings move text about; the marks don't.
  const readings = line ? `${furigana === 'unknown' && keep}${furigana === 'unknown' ? hard.map(Number).join('') : ''}/${chosen ? rules.map((r) => r?.[0] ?? '-').join('') : ''}` : ''
  const moves = furigana === 'all' || furigana === 'unknown' || chosen
  useLayoutEffect(() => act.read(chapter, index, line, moves), [act, chapter, index, line, readings, moves, furigana])
  const own = block.type === 'p' && (block.align || block.indent || /^[\s「『（〈《【〔［“(]/.test(text))
  return createElement(block.type === 'p' ? 'p' : `h${block.level + 1}`, {
    lang: 'ja', 'data-scan': 'hover', 'data-scan-cue': `${chapter}:${index}`,
    className: block.type === 'p' ? [from ? 'rd-goes-on' : own ? '' : 'rd-first', block.align ? `rd-${block.align}` : ''].filter(Boolean).join(' ') || undefined : undefined,
    style: block.type === 'p' && block.indent ? { paddingInlineStart: `${block.indent}em` } : undefined,
  }, draw(stretches, book, furigana === 'point', act.follow))
}

function Image({ block, room, book, act }: { block: Picture; room: Room; book: string; act: BlockActions }) {
  const [size, setSize] = useState(block.width && block.height ? { width: block.width, height: block.height } : null)
  const [gone, setGone] = useState(false)
  // Beside a caption there has to be room for the caption.
  const share = block.caption ? 0.75 : 1
  const most = { width: room.width * share, height: room.height * share }
  const scale = size ? Math.min(1, most.width / size.width, most.height / size.height) : 1
  useLayoutEffect(() => act.moved(), [act, size, gone])
  return (
    <figure className={block.full ? 'rd-full' : undefined}>
      {gone ? <p className="rd-gone quiet">{block.alt || 'This picture can’t be shown'}</p> : (
        <button type="button" className="rd-picture" aria-label={block.alt ? `Show larger: ${block.alt}` : 'Show the picture larger'} onClick={() => act.enlarge(block)}>
          <img src={bookImage(book, block.image)} alt={block.alt} draggable={false} style={size ? { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) } : { maxWidth: most.width, maxHeight: most.height }}
            onError={() => setGone(true)} onLoad={(e) => { const { naturalWidth: width, naturalHeight: height } = e.currentTarget; if (!size && width && height) setSize({ width, height }) }} />
        </button>
      )}
      {block.caption && <figcaption lang="ja" data-scan="hover"><Plain runs={block.caption} book={book} follow={act.follow} /></figcaption>}
    </figure>
  )
}

/** One part of a chapter: always exactly one element, so that the page can find it by its number. */
export const Block = memo(function Block({ block, chapter, index, book, furigana, room, breaks, act, from, to }: Part & { block: BookBlock; chapter: number; index: number; book: string; furigana: BookFurigana; room: Room; breaks: boolean; act: BlockActions }) {
  if ('runs' in block) return <Text block={block} chapter={chapter} index={index} book={book} furigana={furigana} act={act} from={from} to={to} />
  if (block.type === 'image') return <Image block={block} room={room} book={book} act={act} />
  if (block.type === 'rule') return <hr />
  return <div className={breaks ? 'rd-break' : undefined} />
})
