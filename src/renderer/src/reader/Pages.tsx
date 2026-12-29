import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { blockText, type BookChapter, type BookPlace } from '@shared/books'
import { prepareTexts } from '@/books/words'
import { reducedMotion } from '@/lib/theme'
import { usePopup } from '@/popup/store'
import { useApp } from '@/store/app'
import { Block, type BlockActions } from './Block'
import { charsOf, firstChar, gapOf, lettersOf, padOf } from './measure'
import { MOST, beginFor, fill, order, pageBreaks } from './text'
import { realPlace, type ViewProps } from './view'

/** The part of a chapter that is in the page. It begins with a page, and its last page is only shown when nothing is missing from it:
 *  otherwise the next part begins with that one. So the text runs on as if all of it were there. */
interface Part {
  chapter: number
  from: number
  /** characters of the first block that were on the pages before */
  skip: number
  to: number
  /** where this run of parts ends, with a short page when that is not the end of the chapter */
  stop: number
}
/** What to show once a part is laid out: the page with a place, or the page before it. */
type Goal = { at: BookPlace; before?: true }
/** Text waits this long for its readings, so that it doesn't move right after it appears. */
const PATIENCE = 700

export function Pages({ ref, book, chapters, shape, dress, fade: fades, furigana, start, act, onSpot, lines }: ViewProps) {
  const fail = useApp((s) => s.fail)
  const [part, setPart] = useState<Part | null>(null)
  const [tick, again] = useState(0)
  const flow = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const lead = useRef<HTMLDivElement>(null)
  const goal = useRef<Goal>({ at: start })
  /** the place that stays on the page when its look changes */
  const anchor = useRef<BookPlace>(start)
  /** the parts before this one */
  const past = useRef<Part[]>([])
  const now = useRef({ page: 0, first: 0, last: 0, more: false, look: '', shown: false })
  const busy = useRef(false)
  const live = useRef(true)
  const turned = useRef(0)
  const cold = useRef(0)
  const waiting = useRef(new Set<string>())
  const tell = useRef(onSpot)
  tell.current = onSpot

  const gap = gapOf(shape)
  const step = (shape.vertical ? shape.height : shape.width) + gap
  const depth = shape.vertical ? shape.width : shape.height
  const look = `${shape.vertical}/${shape.width}/${shape.height}/${shape.size}/${shape.line}/${furigana}/${dress.key}`

  /** Lays a place out without knowing the pages before it. */
  const open = useCallback((chapter: BookChapter, at: BookPlace) => {
    const { blocks } = chapter
    const block = Math.min(at.block, blocks.length - 1)
    const from = beginFor(blocks, block)
    past.current = []
    goal.current = { at: { ...at, block } }
    anchor.current = goal.current.at
    cold.current = performance.now()
    setPart({ chapter: at.chapter, from, skip: 0, to: fill(blocks, from, blocks.length, MOST), stop: blocks.length })
  }, [])
  const go = useCallback(async (to: BookPlace) => {
    busy.current = true
    try {
      let at = realPlace(book, to)
      let chapter = await chapters.load(at.chapter)
      if (!chapter.blocks.some((b) => b.type !== 'break')) {
        const other = await chapters.beside(at.chapter, 1) ?? await chapters.beside(at.chapter, -1)
        if (other === null) return
        at = { chapter: other, block: 0, at: 0 }
        chapter = await chapters.load(other)
      }
      const first = beginFor(chapter.blocks, at.block)
      await lettersOf(chapter.blocks.slice(first, fill(chapter.blocks, Math.max(first, at.block), chapter.blocks.length, MOST)))
      if (live.current) open(chapter, at)
    } catch (e) { fail(e) } finally { busy.current = false }
  }, [book, chapters, open, fail])
  // Only once: what comes later goes through `go`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { live.current = true; void go(start); return () => { live.current = false } }, [])

  const el = (block: number) => flow.current!.children[1 + block - part!.from]
  const pageOf = (r: DOMRect) => { const f = flow.current!.getBoundingClientRect(); return Math.floor(((shape.vertical ? r.top - f.top : r.left - f.left) + 2) / step) }
  /** The page of a place in this part. */
  const pageAt = ({ block, at }: BookPlace): number => {
    const e = el(block)
    const chars = charsOf(e)
    for (let i = Math.min(at, chars.length - 1); i >= 0; i--) { const r = chars.rect(i); if (r) return pageOf(r) }
    return pageOf(e.getClientRects()[0] ?? e.getBoundingClientRect())
  }
  /** The first place on a page or after it. */
  const firstOn = (page: number): BookPlace | null => {
    const { chapter, from, to } = part!
    for (let block = from; block < to; block++) {
      const e = el(block)
      const rects = e.getClientRects()
      if (!rects.length || e.matches('div') || pageOf(rects[rects.length - 1]) < page) continue
      if (pageOf(rects[0]) >= page) return { chapter, block, at: 0 }
      const at = firstChar(e, (r) => pageOf(r) >= page)
      if (at !== null) return { chapter, block, at }
    }
    return null
  }
  const endOf = (): number => {
    for (let block = part!.to - 1; block >= part!.from; block--) {
      const rects = el(block).getClientRects()
      if (rects.length && !el(block).matches('div')) return pageOf(rects[rects.length - 1])
    }
    return 0
  }
  /** Moves the first block down so far that its text goes on where the page before ended. */
  const align = (): number => {
    const { chapter, from, skip } = part!
    const s = lead.current!.style
    s.blockSize = '0px'
    if (!skip) return 0
    const at = { chapter, block: from, at: skip }
    const r = charsOf(el(from)).rect(skip)
    if (!r) return 0
    const f = flow.current!.getBoundingClientRect()
    const above = shape.vertical ? f.right - r.right - (shape.line - r.width) / 2 : r.top - f.top - (shape.line - r.height) / 2
    if (above < shape.line * 0.3) return pageOf(r)
    // A little less than what is needed: the line doesn't fit in the rest and goes to the next page.
    for (let less = 0.4; less < 3; less += 0.5) {
      s.blockSize = `${Math.max(0, depth - above - shape.line * less)}px`
      const page = pageAt(at)
      const first = firstOn(page)
      if (first && order(first, at) === 0) return page
    }
    s.blockSize = '0px'
    return pageAt(at)
  }

  const report = (page: number) => {
    const { chapter, to, stop } = part!
    const blocks = chapters.peek(chapter)!.blocks
    const { last, more } = now.current
    const from = firstOn(page) ?? anchor.current
    const next = page < last || more ? firstOn(page + 1) ?? { chapter, block: to, at: 0 } : stop < blocks.length ? { chapter, block: stop, at: 0 } : null
    return { from, next }
  }
  const show = (page: number, keep: boolean) => {
    const b = box.current!
    now.current.page = page
    if (shape.vertical) b.scrollTop = page * step; else b.scrollLeft = page * step
    const { from, next } = report(page)
    if (!keep) anchor.current = from
    const at = anchor.current
    const blocks = chapters.peek(part!.chapter)!.blocks
    const end = !next && part!.stop >= blocks.length
    tell.current({ at, from, to: next, last: end && part!.chapter >= chapters.count - 1 })
    // The last chapters of a book may have nothing in them.
    if (end && part!.chapter < chapters.count - 1) chapters.beside(part!.chapter, 1).then((c) => { if (c === null && live.current && anchor.current === at) tell.current({ at, from, to: null, last: true }) }, fail)
  }
  const next = (): Part => {
    const { chapter, to, stop } = part!
    const { blocks } = chapters.peek(chapter)!
    const from = (now.current.more ? firstOn(now.current.last + 1) : null) ?? { chapter, block: to, at: 0 }
    const end = from.block >= stop ? blocks.length : stop
    return { chapter, from: from.block, skip: from.at, to: fill(blocks, from.block, end, MOST, from.at), stop: end }
  }

  // Everything is measured before it is painted, so nothing is ever seen moving.
  useLayoutEffect(() => {
    if (!part) return
    const blocks = chapters.peek(part.chapter)?.blocks
    if (!blocks) return
    const n = now.current
    if (n.look !== look) {
      const first = !n.look
      n.look = look
      if (!first) return open(chapters.peek(part.chapter)!, anchor.current)
    }
    n.first = align()
    const end = endOf()
    n.more = part.to < part.stop
    n.last = n.more ? end - 1 : end
    if (n.last < n.first) return setPart({ ...part, to: fill(blocks, part.to, part.stop, MOST) })
    const { at, before } = goal.current
    let page = n.last
    if (at.chapter === part.chapter && at.block < part.to) {
      if (at.block >= part.from) page = pageAt(at)
      if (before) { const first = firstOn(page); if (first && order(first, at) >= 0) page-- }
      if (page > n.last && n.more) { past.current.push(part); return setPart(next()) }
    } else if (n.more && at.chapter === part.chapter) { past.current.push(part); return setPart(next()) }
    page = Math.max(n.first, Math.min(page, n.last))
    // Going back always lands on the page's own first place; anything else keeps the place that was asked for.
    show(page, !before)
    goal.current = { at: anchor.current }
    const missing = performance.now() - cold.current < PATIENCE && blocks.slice(part.from, part.to).some((_, i) => waiting.current.has(`${part.chapter}:${part.from + i}`))
    box.current!.style.opacity = missing ? '0' : ''
    if (missing) { const t = setTimeout(() => again((x) => x + 1), PATIENCE); return () => clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, look, tick])

  const turn = async (dir: 1 | -1) => {
    if (busy.current || !part || !box.current) return
    const n = now.current
    const at = performance.now()
    const calm = fades && at - turned.current > 250 && !reducedMotion()
    turned.current = at
    usePopup.getState().close()
    const fade = () => { if (calm) box.current?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' }) }
    const { blocks } = chapters.peek(part.chapter)!
    if (dir === 1) {
      if (n.page < n.last) { show(n.page + 1, false); goal.current = { at: anchor.current } }
      else if (n.more || part.stop < blocks.length) {
        const p = next()
        past.current.push(part)
        goal.current = { at: { chapter: p.chapter, block: p.from, at: p.skip } }
        anchor.current = goal.current.at
        setPart(p)
      } else {
        busy.current = true
        try {
          const c = await chapters.beside(part.chapter, 1)
          if (c === null || !live.current) return
          const { blocks: b } = await chapters.load(c)
          past.current.push(part)
          goal.current = { at: { chapter: c, block: 0, at: 0 } }
          anchor.current = goal.current.at
          setPart({ chapter: c, from: 0, skip: 0, to: fill(b, 0, b.length, MOST), stop: b.length })
        } catch (e) { return fail(e) } finally { busy.current = false }
      }
      return fade()
    }
    if (n.page > n.first) { show(n.page - 1, false); goal.current = { at: anchor.current }; return fade() }
    const here: BookPlace = { chapter: part.chapter, block: part.from, at: part.skip }
    const known = past.current.pop()
    if (known) {
      busy.current = true
      try { await chapters.load(known.chapter) } catch (e) { past.current.push(known); return fail(e) } finally { busy.current = false }
      if (!live.current) return
      goal.current = { at: here, before: true }
      setPart(known)
    } else if (part.from > 0) {
      const from = beginFor(blocks, part.from - 1)
      goal.current = { at: here, before: true }
      setPart({ chapter: part.chapter, from, skip: 0, to: fill(blocks, from, part.from, MOST), stop: part.from })
    } else {
      busy.current = true
      try {
        const c = await chapters.beside(part.chapter, -1)
        if (c === null || !live.current) return
        const chapter = await chapters.load(c)
        const { length } = chapter.blocks
        const last = chapter.blocks.findLastIndex((b) => b.type !== 'break')
        open(chapter, { chapter: c, block: last, at: Math.max(0, blockText(chapter.blocks[last]).length - 1) })
        goal.current = { at: { chapter: c, block: length, at: 0 }, before: true }
      } catch (e) { return fail(e) } finally { busy.current = false }
    }
    fade()
  }
  useImperativeHandle(ref, () => ({ turn: (s) => void turn(s), go: (p) => void go(p) }))

  // What comes next is read from the disk and analyzed while nobody waits for it.
  useEffect(() => {
    if (!part) return
    const t = setTimeout(async () => {
      try {
        const { blocks } = await chapters.load(part.chapter)
        const coming = blocks.slice(part.to, fill(blocks, part.to, blocks.length, MOST))
        const after = await chapters.beside(part.chapter, 1)
        await chapters.beside(part.chapter, -1)
        if (!live.current) return
        if (!coming.length && after !== null) { const b = (await chapters.load(after)).blocks; coming.push(...b.slice(0, fill(b, 0, b.length, MOST))) }
        chapters.keep(part.chapter, after ?? part.chapter)
        prepareTexts(coming.map(blockText).filter(Boolean))
        await lettersOf(coming)
      } catch { /* said when somebody goes there */ }
    }, 400)
    return () => clearTimeout(t)
  }, [part, chapters])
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
  const blocks = part && chapters.peek(part.chapter)?.blocks
  const breaks = useMemo(() => (blocks ? pageBreaks(blocks) : []), [blocks])
  const room = useMemo(() => ({ width: shape.width, height: shape.height }), [shape.width, shape.height])
  const pad = padOf(shape)
  return (
    <div ref={box} className="rd-page" data-ready={!!part || undefined}
      // Something may scroll the box, such as the focus on a link: the page with it, never half of one.
      onScroll={(e) => { const at = shape.vertical ? e.currentTarget.scrollTop : e.currentTarget.scrollLeft; const n = now.current; if (part && Math.abs(at - n.page * step) > 1) show(n.page, true) }}
      onFocus={(e) => { const r = e.target.getClientRects()[0]; if (part && r) { const p = pageOf(r); const n = now.current; if (p !== n.page && p >= n.first && p <= n.last) { show(p, false); goal.current = { at: anchor.current } } } }}
      style={{ left: shape.left - (shape.vertical ? pad : 0), top: shape.top - (shape.vertical ? 0 : pad), width: shape.width + (shape.vertical ? pad * 2 : 0), height: shape.height + (shape.vertical ? 0 : pad * 2), padding: shape.vertical ? `0 ${pad}px` : `${pad}px 0`, fontSize: shape.size, lineHeight: `${shape.line}px` }}>
      <div ref={flow} className={`rd-flow ${part?.skip || part?.from ? 'is-cont' : ''}`} style={{ ...dress.style, width: shape.width, height: shape.height, columnWidth: step - gap, columnGap: gap }}>
        <div ref={lead} />
        {part && blocks && blocks.slice(part.from, part.to).map((b, i) => <Block key={`${part.chapter}:${part.from + i}`} block={b} chapter={part.chapter} index={part.from + i} book={book.id} furigana={furigana} room={room} breaks={breaks[part.from + i]} act={acts} />)}
      </div>
    </div>
  )
}
