import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { blockText, type BookPlace } from '@shared/books'
import type { LineText } from '@shared/types'
import { prepareTexts, readTexts } from '@/books/words'
import { reducedMotion } from '@/lib/theme'
import { usePopup } from '@/popup/store'
import { useApp } from '@/store/app'
import { Block, type BlockActions } from './Block'
import { charsOf, firstChar, gapOf, lettersOf, padOf } from './measure'
import { pageStarts, pageWith, type Count } from './text'
import { realPlace, type ViewProps } from './view'

/** A page as the reader counts them, with the places of all pages of its chapter. */
interface Page { chapter: number; starts: { block: number; at: number }[]; index: number }
/** What to show of a page that is too long for the window: where a place is, or one of its ends. */
type Goal = { at: BookPlace } | 'first' | 'last'
/** Text waits this long for its readings, so that it doesn't move right after it appears. */
const PATIENCE = 700

/** Pages that hold a number of words, phrases, sentences or paragraphs. One that doesn't fit in the window goes on on the next. */
export function Counted({ ref, book, chapters, shape, dress, fade, furigana, start, act, onSpot, lines, count }: ViewProps & { count: Count }) {
  const fail = useApp((s) => s.fail)
  const [page, setPage] = useState<Page | null>(null)
  const [tick, again] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const flow = useRef<HTMLDivElement>(null)
  const goal = useRef<Goal>({ at: start })
  /** the place that stays on the page when its look changes */
  const anchor = useRef<BookPlace>(start)
  const now = useRef({ part: 0, first: 0, last: 0 })
  const looked = useRef('')
  const since = useRef(0)
  const turned = useRef(0)
  const waiting = useRef(new Set<string>())
  /** only the last of several requests counts */
  const asked = useRef(0)
  const busy = useRef(false)
  const tell = useRef(onSpot)
  tell.current = onSpot

  const { vertical } = shape
  const gap = gapOf(shape)
  const step = (vertical ? shape.height : shape.width) + gap
  const depth = vertical ? shape.width : shape.height
  const look = `${vertical}/${shape.width}/${shape.height}/${shape.size}/${shape.line}/${furigana}/${dress.key}`

  // One set of pages for each chapter; all of them are counted again when the number changes.
  const { unit, count: many, whole } = count
  const tables = useMemo(() => new Map<number, Page['starts']>(), [unit, many, whole, chapters])
  const table = useCallback(async (chapter: number): Promise<Page['starts']> => {
    const had = tables.get(chapter)
    if (had) return had
    const { blocks } = await chapters.load(chapter)
    let read: (LineText | null)[] = []
    if (unit === 'words') {
      // In steps, so that a long chapter doesn't hold up everything else.
      const texts = blocks.map((b) => ('runs' in b && b.type === 'p' ? blockText(b) : ''))
      for (let i = 0; i < texts.length; i += 40) read = read.concat(await Promise.all(texts.slice(i, i + 40).map(async (t) => (t.trim() ? (await readTexts([t]))[0] : null))))
    }
    const starts = pageStarts(blocks, { unit, count: many, whole }, (i) => read[i])
    tables.set(chapter, starts)
    return starts
  }, [tables, chapters, unit, many, whole])

  const show = useCallback(async (chapter: number, pick: (starts: Page['starts']) => number, to: Goal) => {
    const mine = ++asked.current
    busy.current = true
    try {
      const starts = await table(chapter)
      const { blocks } = await chapters.load(chapter)
      const index = Math.max(0, Math.min(pick(starts), starts.length - 1))
      await lettersOf(blocks.slice(starts[index]?.block ?? 0, (starts[index + 1]?.block ?? blocks.length - 1) + 1))
      if (mine !== asked.current) return
      goal.current = to
      since.current = performance.now()
      setPage({ chapter, starts, index })
    } catch (e) { if (mine === asked.current) fail(e) } finally { if (mine === asked.current) busy.current = false }
  }, [table, chapters, fail])
  const go = useCallback(async (to: BookPlace) => {
    try {
      let at = realPlace(book, to)
      if (!(await chapters.load(at.chapter)).blocks.some((b) => b.type !== 'break')) {
        const other = await chapters.beside(at.chapter, 1) ?? await chapters.beside(at.chapter, -1)
        if (other === null) return
        at = { chapter: other, block: 0, at: 0 }
      }
      anchor.current = at
      await show(at.chapter, (starts) => pageWith(starts, at), { at })
    } catch (e) { fail(e) }
  }, [book, chapters, show, fail])
  // At first, and when the pages are counted in another way.
  useEffect(() => { void go(anchor.current) }, [go])
  useEffect(() => () => { asked.current++ }, [])

  const blocks = page && chapters.peek(page.chapter)?.blocks
  const from = page?.starts[page.index]
  const until = page?.starts[page.index + 1]
  const end = blocks ? (until ? until.block + (until.at ? 1 : 0) : blocks.length) : 0

  const pageOf = (r: DOMRect) => { const f = flow.current!.getBoundingClientRect(); return Math.floor(((vertical ? r.top - f.top : r.left - f.left) + 2) / step) }
  const parts = () => [...flow.current!.children].flatMap((e, i) => { const rects = e.matches('div') ? [] : [...e.getClientRects()].filter((r) => r.width > 0 || r.height > 0); return rects.length ? [{ e, block: from!.block + i, rects }] : [] })
  /** The first place on a part of the page that the window shows. */
  const firstOn = (part: number): BookPlace | null => {
    const { chapter } = page!
    if (part <= now.current.first) return { chapter, ...from! }
    for (const { e, block, rects } of parts()) {
      if (pageOf(rects[rects.length - 1]) < part) continue
      if (pageOf(rects[0]) >= part) return { chapter, block, at: 0 }
      const at = firstChar(e, (r) => pageOf(r) >= part)
      if (at !== null) return { chapter, block, at }
    }
    return null
  }
  const partWith = (p: BookPlace): number => {
    const e = p.chapter === page!.chapter ? flow.current!.children[p.block - from!.block] : undefined
    if (!e) return now.current.first
    const chars = charsOf(e)
    for (let i = Math.min(p.at, chars.length - 1); i >= 0; i--) { const r = chars.rect(i); if (r) return pageOf(r) }
    const [r] = e.getClientRects()
    return r ? pageOf(r) : now.current.first
  }
  const put = (part: number, keep: boolean) => {
    now.current.part = part
    if (vertical) box.current!.scrollTop = part * step; else box.current!.scrollLeft = part * step
    const { chapter } = page!
    const first = firstOn(part) ?? { chapter, ...from! }
    const next = part < now.current.last ? firstOn(part + 1) : until ? { chapter, ...until } : null
    if (!keep) anchor.current = first
    const at = anchor.current
    tell.current({ at, from: first, to: next, last: !next && chapter >= chapters.count - 1 })
    // The last chapters of a book may have nothing in them.
    if (!next && chapter < chapters.count - 1) chapters.beside(chapter, 1).then((c) => { if (c === null && anchor.current === at) tell.current({ at, from: first, to: null, last: true }) }, fail)
  }

  // Everything is measured before it is painted, so nothing is ever seen moving.
  useLayoutEffect(() => {
    if (!page || !blocks) return
    const f = flow.current!
    f.style.translate = ''
    const rects = parts().flatMap((p) => p.rects)
    const at = rects.map(pageOf)
    now.current.first = at.length ? Math.min(...at) : 0
    now.current.last = at.length ? Math.max(...at) : 0
    const { first, last } = now.current
    if (rects.length && first === last) {
      // A short page stands in the middle.
      const edge = f.getBoundingClientRect()
      const used = vertical ? edge.right - Math.min(...rects.map((r) => r.left)) : Math.max(...rects.map((r) => r.bottom)) - edge.top
      const before = vertical ? edge.right - Math.max(...rects.map((r) => r.right)) : Math.min(...rects.map((r) => r.top)) - edge.top
      const by = Math.max(0, Math.round((depth - used - before) / 2))
      f.style.translate = vertical ? `${-by}px 0` : `0 ${by}px`
    }
    if (looked.current !== look) { if (looked.current) goal.current = { at: anchor.current }; looked.current = look }
    const g = goal.current
    put(g === 'first' ? first : g === 'last' ? last : Math.max(first, Math.min(partWith(g.at), last)), g !== 'first' && g !== 'last')
    goal.current = { at: anchor.current }
    const missing = performance.now() - since.current < PATIENCE && blocks.slice(from!.block, end).some((_, i) => waiting.current.has(`${page.chapter}:${from!.block + i}`))
    box.current!.style.opacity = missing ? '0' : ''
    if (missing) { const t = setTimeout(() => again((x) => x + 1), PATIENCE); return () => clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, look, tick])

  const turn = async (dir: 1 | -1) => {
    if (busy.current || !page || !box.current) return
    const { part, first, last } = now.current
    const at = performance.now()
    const calm = fade && at - turned.current > 250 && !reducedMotion()
    turned.current = at
    usePopup.getState().close()
    if (dir === 1 ? part < last : part > first) { put(part + dir, false); goal.current = { at: anchor.current } }
    else {
      const { chapter, starts, index } = page
      const to = dir === 1 ? 'first' : 'last'
      if (starts[index + dir]) await show(chapter, () => index + dir, to)
      else {
        busy.current = true
        let c: number | null = null
        try { c = await chapters.beside(chapter, dir) } catch (e) { fail(e) } finally { busy.current = false }
        if (c === null) return
        await show(c, (s) => (dir === 1 ? 0 : s.length - 1), to)
      }
    }
    if (calm) box.current?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' })
  }
  useImperativeHandle(ref, () => ({ turn: (s) => void turn(s), go: (p) => void go(p) }))

  // What comes next is read, counted and analyzed while nobody waits for it.
  useEffect(() => {
    if (!page || !blocks) return
    const t = setTimeout(async () => {
      try {
        const next = page.starts[page.index + 1]
        const after = await chapters.beside(page.chapter, 1)
        const before = await chapters.beside(page.chapter, -1)
        chapters.keep(page.chapter, after ?? page.chapter)
        for (const c of tables.keys()) if (c !== page.chapter && c !== after && c !== before) tables.delete(c)
        const coming = next ? blocks.slice(next.block, (page.starts[page.index + 2]?.block ?? blocks.length - 1) + 1) : after !== null ? (await chapters.load(after)).blocks.slice(0, 12) : []
        prepareTexts(coming.map(blockText).filter(Boolean))
        if (after !== null) await table(after)
        await lettersOf(coming)
      } catch { /* said when somebody goes there */ }
    }, 300)
    return () => clearTimeout(t)
  }, [page, blocks, chapters, table, tables])
  // Letters that arrive late have other widths.
  useEffect(() => {
    const f = () => again((x) => x + 1)
    document.fonts.addEventListener('loadingdone', f)
    return () => document.fonts.removeEventListener('loadingdone', f)
  }, [])

  const acts = useMemo<BlockActions>(() => ({
    ...act,
    moved: () => again((x) => x + 1),
    read(chapter, block, line, moved) {
      const key = `${chapter}:${block}`
      if (line) lines.set(key, line)
      if (line || !moved) waiting.current.delete(key); else waiting.current.add(key)
      if (moved && line) again((x) => x + 1)
    },
  }), [act, lines])
  const room = useMemo(() => ({ width: shape.width, height: shape.height }), [shape.width, shape.height])
  const pad = padOf(shape)
  return (
    <div ref={box} className="rd-page" data-ready={!!page || undefined}
      // Something may scroll the box, such as the focus on a link: the page with it, never half of one.
      onScroll={(e) => { const at = vertical ? e.currentTarget.scrollTop : e.currentTarget.scrollLeft; if (page && Math.abs(at - now.current.part * step) > 1) put(now.current.part, true) }}
      onFocus={(e) => { const [r] = e.target.getClientRects(); if (page && r) { const p = pageOf(r); const { part, first, last } = now.current; if (p !== part && p >= first && p <= last) { put(p, false); goal.current = { at: anchor.current } } } }}
      style={{ left: shape.left - (vertical ? pad : 0), top: shape.top - (vertical ? 0 : pad), width: shape.width + (vertical ? pad * 2 : 0), height: shape.height + (vertical ? 0 : pad * 2), padding: vertical ? `0 ${pad}px` : `${pad}px 0`, fontSize: shape.size, lineHeight: `${shape.line}px` }}>
      <div ref={flow} className="rd-flow is-counted" style={{ ...dress.style, width: shape.width, height: shape.height, columnWidth: step - gap, columnGap: gap }}>
        {page && blocks && from && blocks.slice(from.block, end).map((b, i) => {
          const block = from.block + i
          return <Block key={`${page.chapter}:${block}`} block={b} chapter={page.chapter} index={block} book={book.id} furigana={furigana} room={room} breaks={false} act={acts}
            from={!i && from.at ? from.at : undefined} to={until && block === until.block ? until.at : undefined} />
        })}
      </div>
    </div>
  )
}
