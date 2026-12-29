import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { blockText, type BookPlace } from '@shared/books'
import { prepareTexts } from '@/books/words'
import { reducedMotion } from '@/lib/theme'
import { usePopup } from '@/popup/store'
import { useApp } from '@/store/app'
import { Block, type BlockActions } from './Block'
import type { Chapters } from './chapters'
import { charsOf, firstChar } from './measure'
import { order, pageBreaks, weight } from './text'
import { realPlace, type ViewProps } from './view'

/** The stretch of the book that is in the page, across chapters: from one block up to, but not including, another. */
interface Stretch { from: BookPlace; to: BookPlace; /** a chapter that has to be read first, to reach further */ wants?: number }

/** The blocks around a place, about so many characters to either side. */
function around(chapters: Chapters, at: BookPlace, before: number, after: number): Stretch {
  const out: Stretch = { from: { ...at, at: 0 }, to: { ...at, at: 0 } }
  let { chapter, block } = at
  for (let n = 0; n < before;) {
    if (block === 0) {
      if (chapter === 0) break
      const c = chapters.peek(chapter - 1)
      if (!c) { out.wants = chapter - 1; break }
      chapter--
      block = c.blocks.length
    } else n += weight(chapters.peek(chapter)!.blocks[--block])
    out.from = { chapter, block, at: 0 }
  }
  ;({ chapter, block } = at)
  for (let n = 0; n < after;) {
    const { blocks } = chapters.peek(chapter)!
    if (block >= blocks.length) {
      if (chapter >= chapters.count - 1) break
      if (!chapters.peek(chapter + 1)) { out.wants = chapter + 1; break }
      chapter++
      block = 0
    } else n += weight(blocks[block++])
    out.to = { chapter, block, at: 0 }
  }
  return out
}

/** A book as one long strip. Only what is near is in the page. */
export function Scroll({ ref, book, chapters, shape, dress, fade, furigana, start, act, onSpot, lines }: ViewProps) {
  const fail = useApp((s) => s.fail)
  const [part, setPart] = useState<Stretch | null>(null)
  const [tick, again] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const flow = useRef<HTMLDivElement>(null)
  /** a place, and how far from the start of the window it is: it stays there whatever happens around it */
  const held = useRef<{ place: BookPlace; at: number }>({ place: start, at: 0 })
  /** where the page itself has scrolled to, as opposed to somebody at it */
  const own = useRef(NaN)
  const live = useRef(true)
  const frame = useRef(0)
  const tell = useRef(onSpot)
  tell.current = onSpot
  const { vertical } = shape
  const look = `${vertical}/${shape.width}/${shape.height}/${shape.size}/${shape.line}/${furigana}/${dress.key}`
  const looked = useRef(look)
  /** what fits in the window at once, in characters */
  const full = useRef(1000)

  const view = () => { const b = box.current!; return vertical ? b.clientWidth : b.clientHeight }
  /** How far something is from where the window begins, in the direction the lines go. */
  const begins = (r: DOMRect) => { const b = box.current!.getBoundingClientRect(); return vertical ? b.left + box.current!.clientLeft + view() - r.right : r.top - b.top }
  const ends = (r: DOMRect) => begins(r) + (vertical ? r.width : r.height)
  const now = () => (vertical ? -box.current!.scrollLeft : box.current!.scrollTop)
  const move = (by: number) => { if (Math.abs(by) >= 1) { if (vertical) box.current!.scrollLeft -= by; else box.current!.scrollTop += by } own.current = now() }
  const parts = () => [...flow.current!.querySelectorAll<HTMLElement>(':scope > section > *')]
  const placeOf = (e: HTMLElement): BookPlace => { const s = e.parentElement!; return { chapter: +s.dataset.chapter!, block: +s.dataset.from! + [...s.children].indexOf(e), at: 0 } }
  const find = (p: BookPlace) => { const s = flow.current!.querySelector<HTMLElement>(`:scope > section[data-chapter="${p.chapter}"]`); return s?.children[p.block - +s.dataset.from!] }
  const rectOf = (p: BookPlace): DOMRect | null => {
    const e = find(p)
    if (!e) return null
    const chars = charsOf(e)
    for (let i = Math.min(p.at, chars.length - 1); i >= 0; i--) { const r = chars.rect(i); if (r) return r }
    return e.getBoundingClientRect()
  }
  /** The first place whose line begins at or after this. */
  const from = (at: number): BookPlace | null => {
    const all = parts()
    let lo = 0
    let hi = all.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ends(all[mid].getBoundingClientRect()) > at) hi = mid; else lo = mid + 1 }
    for (const e of all.slice(lo)) {
      if (e.matches('div')) continue
      const char = begins(e.getBoundingClientRect()) >= at ? 0 : firstChar(e, (r) => begins(r) >= at)
      if (char !== null) return { ...placeOf(e), at: char }
      // A picture that is partly gone is still what one looks at.
      if (!e.matches('[data-scan]') && ends(e.getBoundingClientRect()) > at + view() / 3) return placeOf(e)
    }
    return null
  }

  const put = useCallback((at: BookPlace) => setPart((p) => {
    const next = around(chapters, at, Math.max(2500, full.current * 1.5), Math.max(4500, full.current * 2.5))
    return p && !order(p.from, next.from) && !order(p.to, next.to) && p.wants === next.wants ? p : next
  }), [chapters])
  const go = useCallback(async (to: BookPlace) => {
    try {
      const at = realPlace(book, to)
      const { blocks } = await chapters.load(at.chapter)
      if (!live.current) return
      at.block = Math.max(0, Math.min(at.block, blocks.length - 1))
      held.current = { place: at, at: shape.line / 2 }
      put(at)
      again((x) => x + 1)
    } catch (e) { fail(e) }
  }, [book, chapters, put, fail, shape.line])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { live.current = true; void go(start); return () => { live.current = false; cancelAnimationFrame(frame.current) } }, [])
  useEffect(() => {
    if (part?.wants === undefined) return
    let on = true
    chapters.load(part.wants).then(() => { if (on) put(held.current.place) }, fail)
    return () => { on = false }
  }, [part, chapters, put, fail])

  const report = () => {
    const first = from(0)
    if (!first || !part) return
    const next = from(view())
    const b = box.current!
    const left = vertical ? b.scrollWidth - b.clientWidth + b.scrollLeft : b.scrollHeight - b.clientHeight - b.scrollTop
    const end = part.to.chapter === chapters.count - 1 && part.to.block >= (chapters.peek(part.to.chapter)?.blocks.length ?? Infinity) && left < 4
    tell.current({ at: held.current.place, from: first, to: next, last: end })
  }
  useLayoutEffect(() => {
    if (!part) return
    full.current = Math.ceil((view() / shape.line) * ((vertical ? shape.height : shape.width) / shape.size))
    if (looked.current !== look) { looked.current = look; held.current.at = shape.line / 2; put(held.current.place) }
    const r = rectOf(held.current.place)
    if (r) move(begins(r) - (shape.line - (vertical ? r.width : r.height)) / 2 - held.current.at)
    report()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, look, tick])

  const settle = () => {
    if (!part || Math.abs(now() - own.current) < 1) return
    own.current = NaN
    const place = from(0)
    const r = place && rectOf(place)
    if (!r) return
    held.current = { place: place!, at: begins(r) - (shape.line - (vertical ? r.width : r.height)) / 2 }
    const b = box.current!
    const gone = now()
    const all = vertical ? b.scrollWidth : b.scrollHeight
    const near = view()
    const { blocks } = chapters.peek(part.to.chapter)!
    if ((gone < near && (part.from.block || part.from.chapter)) || (all - gone - near < near && (part.to.block < blocks.length || part.to.chapter < chapters.count - 1))) put(place!)
    report()
  }
  const turn = (dir: 1 | -1) => {
    usePopup.getState().close()
    move(dir * Math.max(shape.line, Math.floor(view() / shape.line - 1) * shape.line))
    own.current = NaN
    settle()
    if (fade && !reducedMotion()) flow.current?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' })
  }
  useImperativeHandle(ref, () => ({ turn, go: (p) => void go(p) }))

  useEffect(() => {
    if (!part) return
    const t = setTimeout(() => {
      chapters.keep(part.from.chapter, part.to.chapter)
      const next = around(chapters, part.to.block ? { ...part.to, block: part.to.block - 1 } : part.to, 0, 4000)
      const texts: string[] = []
      for (let c = next.from.chapter; c <= next.to.chapter; c++) texts.push(...(chapters.peek(c)?.blocks ?? []).slice(c === next.from.chapter ? next.from.block : 0, c === next.to.chapter ? next.to.block : undefined).map(blockText))
      prepareTexts(texts.filter(Boolean))
    }, 400)
    return () => clearTimeout(t)
  }, [part, chapters])
  useEffect(() => {
    const f = () => again((x) => x + 1)
    document.fonts.addEventListener('loadingdone', f)
    return () => document.fonts.removeEventListener('loadingdone', f)
  }, [])

  const acts = useMemo<BlockActions>(() => ({
    ...act,
    moved: () => again((x) => x + 1),
    read(chapter, block, line, moved) {
      if (line) lines.set(`${chapter}:${block}`, line)
      if (moved && line) again((x) => x + 1)
    },
  }), [act, lines])
  const room = useMemo(() => ({ width: shape.width, height: shape.height }), [shape.width, shape.height])
  const sections = part ? Array.from({ length: part.to.chapter - part.from.chapter + 1 }, (_, i) => part.from.chapter + i) : []
  return (
    <div ref={box} className="rd-strip" tabIndex={-1} data-ready={!!part || undefined} style={{ fontSize: shape.size, lineHeight: `${shape.line}px` }}
      onScroll={() => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(settle) }}
      onWheel={(e) => { if (vertical && !e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) box.current!.scrollLeft -= e.deltaMode ? e.deltaY * shape.line : e.deltaY }}>
      <div ref={flow} className="rd-flow" style={{ ...dress.style, ...(vertical ? { height: shape.height, marginTop: shape.top } : { width: shape.width }) }}>
        {part && sections.map((c) => {
          const blocks = chapters.peek(c)?.blocks ?? []
          const breaks = pageBreaks(blocks)
          const first = c === part.from.chapter ? part.from.block : 0
          return (
            <section key={c} data-chapter={c} data-from={first}>
              {blocks.slice(first, c === part.to.chapter ? part.to.block : undefined).map((b, i) => <Block key={first + i} block={b} chapter={c} index={first + i} book={book.id} furigana={furigana} room={room} breaks={breaks[first + i]} act={acts} />)}
            </section>
          )
        })}
      </div>
    </div>
  )
}
