import { create } from 'zustand'
import type { Picked } from '@shared/anki'
import { usePopup, type Open } from './store'

/** What is highlighted in the definitions of a pop-up. It stays when a button is pressed, which would clear the selection of the page. */
interface Now { /** which word of which pop-up */ of: string; text: string; at: Picked[] }
const keyOf = ({ id, pick }: Pick<Open, 'id' | 'pick'>): string => `${id}/${pick}`
const useStore = create<{ now: Now | null; /** still being dragged over */ held: boolean }>(() => ({ now: null, held: false }))

export const pickedIn = (open: Open): { text: string; at: Picked[] } | undefined => {
  const { now } = useStore.getState()
  return now?.of === keyOf(open) ? { text: now.text, at: now.at } : undefined
}
const use = (open: Open): Now | null => useStore((s) => (s.now?.of === keyOf(open) ? s.now : null))
export const usePicked = Object.assign(use, { getState: useStore.getState })
/** The mouse has let go, so something may show up where it was. */
export const usePickedDone = (open: Open): boolean => useStore((s) => s.now?.of === keyOf(open) && !s.held)

/** The text of one definition as html.ts counts it, and what of it lies in the range. */
function within(def: HTMLElement, r: Range): { from: number; to: number; ranges: Range[] } | null {
  const walk = document.createTreeWalker(def, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => (n instanceof Element ? (n.matches('[data-no-count]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT))
  const ranges: Range[] = []
  let at = 0
  let from = -1
  let to = -1
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const size = n.data.length
    const a = n === r.startContainer ? r.startOffset : r.comparePoint(n, 0) < 0 ? size : 0
    const b = n === r.endContainer ? r.endOffset : r.comparePoint(n, size) > 0 ? 0 : size
    if (a < b) {
      if (from < 0) from = at + a
      to = at + b
      const part = document.createRange()
      part.setStart(n, a)
      part.setEnd(n, b)
      ranges.push(part)
    }
    at += size
  }
  return from < 0 ? null : { from, to, ranges }
}

/** Follows what the learner selects in the pop-ups. */
export function watchPicked(): { dragging(): boolean; justPicked(): boolean; stop(): void } {
  /** the button of the mouse went down in a definition and is still down */
  let drag = false
  /** the click that ends such a drag is no click on something */
  let ended = false
  let onButton = false
  const put = (now: Now | null, ranges: Range[] = []) => {
    useStore.setState({ now })
    if (now) CSS.highlights.set('picked', new Highlight(...ranges))
    else CSS.highlights.delete('picked')
  }
  const read = () => {
    const s = getSelection()
    if (!s?.rangeCount || s.isCollapsed) { if (!onButton && useStore.getState().now) put(null); return }
    const r = s.getRangeAt(0)
    const box = [r.startContainer, r.endContainer].map((n) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>('.word-pop[data-depth]')).find(Boolean)
    const open = box && usePopup.getState().stack[+box.dataset.depth!]
    if (!open) return put(null)
    const ranges: Range[] = []
    const at = [...box.querySelectorAll<HTMLElement>('[data-def]')].flatMap((def): Picked[] => {
      const part = r.intersectsNode(def) ? within(def, r) : null
      if (!part) return []
      ranges.push(...part.ranges)
      const [dict, entry, n] = def.dataset.def!.split('/')
      return [{ dict, entry: +entry, def: +n, from: part.from, to: part.to }]
    })
    const text = ranges.map(String).join('').trim()
    if (!text) return put(null)
    put({ of: keyOf(open), text, at }, ranges)
    if (!usePopup.getState().pinned) usePopup.setState({ pinned: true })
  }
  const down = (e: PointerEvent) => {
    const t = e.target instanceof Element ? e.target : null
    drag = e.button === 0 && !!t?.closest('.word-pop [data-def]')
    useStore.setState({ held: drag })
    ended = false
    onButton = !!t?.closest('button') && !t.closest('[data-def]')
  }
  const up = () => { ended = drag && !!useStore.getState().now; drag = false; useStore.setState({ held: false }) }
  const closed = usePopup.subscribe(({ stack }) => { const { now } = useStore.getState(); if (now && !stack.some((o) => keyOf(o) === now.of)) put(null) })
  document.addEventListener('selectionchange', read)
  addEventListener('pointerdown', down, true)
  addEventListener('pointerup', up, true)
  addEventListener('pointercancel', up, true)
  return {
    dragging: () => drag,
    justPicked: () => { const was = ended; ended = false; return was },
    stop: () => {
      closed()
      put(null)
      document.removeEventListener('selectionchange', read)
      removeEventListener('pointerdown', down, true)
      removeEventListener('pointerup', up, true)
      removeEventListener('pointercancel', up, true)
    },
  }
}
