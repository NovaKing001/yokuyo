import { useEffect } from 'react'
import { rangesOf, pointAt, type Pointed } from './point'
import { pointer, underPointer } from './pointer'
import { lookUpAt } from './store'
import { useKnownWords } from '@/known/marks'
import { useApp } from '@/store/app'

/** Highlights the word under the pointer: the one that the pop-up would open and that the number keys mark. Only there while the setting is on. */
export function HoverWord() {
  useEffect(() => {
    let shown: { where: Pointed; from: number; to: number } | null = null
    let busy = false
    let again = false
    let frame = 0
    let gone = false
    document.documentElement.dataset.hoverWord = ''
    const clear = () => { if (shown) { shown = null; CSS.highlights.delete('pointed') } }
    const onShown = (w: Pointed) => !!shown && w.root === shown.where.root && w.text === shown.where.text && w.from === shown.where.from && w.at >= shown.from && w.at < shown.to
    const here = () => pointAt(pointer.x, pointer.y, underPointer())
    const look = async () => {
      frame = 0
      const where = here()
      if (where && onShown(where)) return
      clear()
      if (!where) return
      // One at a time: whoever crosses a line quickly only needs the word they stop at.
      if (busy) { again = true; return }
      busy = true
      try {
        const [first] = await lookUpAt(where)
        const now = here()
        if (gone || !first || !now || now.root !== where.root || now.text !== where.text || now.from !== where.from) return
        const { from, to } = first.scan
        if (now.at < from || now.at >= to) return
        shown = { where, from, to }
        // Of the text as it is now: the line may have been drawn again meanwhile.
        const mark = new Highlight(...rangesOf(now.pieces, now.from + from, now.from + to))
        mark.priority = -1 // the word that is open is marked more strongly
        CSS.highlights.set('pointed', mark)
      } catch { /* the pop-up and the keys say what is wrong; this is only a help */ } finally {
        busy = false
        if (again && !gone) { again = false; void look() }
      }
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      if (e.buttons & 3) return clear() // selecting text, or dragging
      frame ||= requestAnimationFrame(() => void look())
    }
    // A mark draws the line anew, which cuts the highlight short. So does a choice for the furigana of a word.
    const anew = () => { if (shown) { clear(); frame ||= requestAnimationFrame(() => void look()) } }
    const offs = [useKnownWords.subscribe((s, before) => { if (s.words !== before.words) anew() }), useApp.subscribe((s, before) => { if (s.settings.furiganaWords !== before.settings.furiganaWords) anew() })]
    addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', clear)
    return () => {
      gone = true
      offs.forEach((off) => off())
      delete document.documentElement.dataset.hoverWord
      cancelAnimationFrame(frame)
      clear()
      removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', clear)
    }
  }, [])
  return null
}
