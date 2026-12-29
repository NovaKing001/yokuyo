import { blockText, type BookBlock } from '@shared/books'
import type { Shape } from './text'

/** Where the characters of a block are on the screen. Readings above them are left out, like everywhere a place is counted. */
export function charsOf(el: Element): { length: number; rect(at: number): DOMRect | null; ranges(from: number, to: number): Range[] } {
  const nodes: { node: Text; at: number }[] = []
  let length = 0
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n instanceof Element ? (n.localName === 'rt' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT))
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) { nodes.push({ node: n, at: length }); length += n.data.length }
  const range = document.createRange()
  const ranges = (from: number, to: number) => nodes.flatMap(({ node, at }) => {
    const a = Math.max(from, at)
    const b = Math.min(to, at + node.data.length)
    if (a >= b) return []
    const r = document.createRange()
    r.setStart(node, a - at)
    r.setEnd(node, b - at)
    return [r]
  })
  return {
    length, ranges,
    rect(at) {
      let lo = 0
      let hi = nodes.length - 1
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid].at <= at) lo = mid; else hi = mid - 1 }
      const n = nodes[lo]
      if (!n || at >= length) return null
      range.setStart(n.node, at - n.at)
      range.setEnd(n.node, at - n.at + 1)
      return [...range.getClientRects()].findLast((r) => r.width > 0 && r.height > 0) ?? null
    },
  }
}
/** The first character for which something holds that stays true from there on; null when it holds for none.
 *  One that takes up no room, such as a space at the end of a line, counts like the next one that does. */
export function firstChar(el: Element, holds: (r: DOMRect) => boolean): number | null {
  const chars = charsOf(el)
  const at = (i: number) => { for (let k = i; k < chars.length; k++) { const r = chars.rect(k); if (r) return holds(r) } return true }
  let lo = 0
  let hi = chars.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid)) hi = mid; else lo = mid + 1 }
  return lo < chars.length && chars.rect(lo) ? lo : null
}
/** The space between two pages, where nothing is ever seen. */
export const gapOf = (s: Shape) => s.size * 3
/** Room beside the lines, for readings and marks at the edge of a page. */
export const padOf = (s: Shape) => Math.round(s.size * 0.7)
/** The font comes in many small files, each with some of the letters. With these at hand the text doesn't change after it appears. */
export async function lettersOf(blocks: BookBlock[]): Promise<void> {
  const { fontFamily: family, fontWeight: weight } = getComputedStyle(document.querySelector('.rd-flow') ?? document.body)
  const text = (head: boolean) => [...new Set(blocks.filter((b) => (b.type === 'h') === head).map(blockText).join(''))].join('')
  await Promise.race([Promise.allSettled([document.fonts.load(`${weight} 20px ${family}`, text(false)), document.fonts.load(`900 20px ${family}`, text(true))]), new Promise((r) => setTimeout(r, 500))])
}
