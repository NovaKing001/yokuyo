/** Finds the text under the pointer, and where it is on the screen. */

const SKIP = 'rt, rp, .sr-only, [aria-hidden="true"], [data-no-scan]'
/** how much text around the pointer is read, to either side */
const REACH = 120

export interface Piece { node: Text; at: number; /** how long its text was then */ size: number }
export interface Pointed {
  root: HTMLElement
  /** the sentence around the pointer */
  text: string
  /** the character under the pointer, in `text` */
  at: number
  /** where `text` begins in all the text of the root */
  from: number
  pieces: Piece[]
  /** what stands right before and after `text`: 「うわっ」 and 「うわっ！」 are not taken apart in the same way */
  before?: string
  after?: string
}

const inline = (display: string): boolean => /^(inline|ruby|contents)/.test(display)
/** A box in the row, like a word in Practice: whatever is in it, the row goes on. */
const inRow = (display: string): boolean => /^(inline-|ruby)/.test(display)

/** All text of an element as one string. A new row or paragraph is a line break, and readings above kanji are left out. */
export function readText(root: HTMLElement): { text: string; pieces: Piece[] } {
  const pieces: Piece[] = []
  let text = ''
  const cut = () => { if (text && !text.endsWith('\n')) text += '\n' }
  const walk = (n: Node, boxed: boolean) => {
    if (n instanceof Text) {
      if (!n.data) return
      pieces.push({ node: n, at: text.length, size: n.data.length })
      text += n.data
    } else if (n instanceof HTMLBRElement) cut()
    else if (n instanceof Element && !n.matches(SKIP)) {
      // What a book leaves for the next page is hidden, and still part of its text.
      const { display } = getComputedStyle(n)
      const block = n !== root && !boxed && !(n as HTMLElement).hidden && !inline(display)
      if (block) cut()
      n.childNodes.forEach((x) => walk(x, boxed || (n !== root && inRow(display))))
      if (block) cut()
    }
  }
  walk(root, false)
  return { text, pieces }
}

/** The rows that a stretch of the text takes up on the screen. */
export function rangesOf(pieces: Piece[], from: number, to: number): Range[] {
  const out: Range[] = []
  for (const { node, at } of pieces) {
    const a = Math.max(from, at)
    const b = Math.min(to, at + node.data.length)
    if (a >= b || !node.isConnected) continue
    const r = document.createRange()
    r.setStart(node, a - at)
    r.setEnd(node, b - at)
    out.push(r)
  }
  return out
}
/** The same for a place that was pointed at before: a mark draws the words of the line anew, and then the old pieces are gone. */
export function rangesAt(where: Pointed, from: number, to: number): Range[] {
  if (where.root.isConnected && where.pieces.some((p) => !p.node.isConnected || p.node.data.length !== p.size)) {
    const now = readText(where.root)
    if (now.text.startsWith(where.text, where.from)) where.pieces = now.pieces
  }
  return rangesOf(where.pieces, where.from + from, where.from + to)
}
export const rowsOf = (ranges: Range[]): DOMRect[] => ranges.flatMap((r) => [...r.getClientRects()]).filter((r) => r.width > 0 && r.height > 0)
/** Whether lines go from top to bottom, as in many novels. */
export const isVertical = (el: Element): boolean => getComputedStyle(el).writingMode.startsWith('vertical')
/** How far beside a line the pointer still counts as on it: x and y. */
export const reach = (root: Element, near: number, beside: number): [number, number] => (isVertical(root) ? [beside, near] : [near, beside])

/** Slices out the sentence: a phrase never goes across its end. */
export function sentenceAt(text: string, at: number): { from: number; to: number } {
  const end = /[。！？!?\n]/
  let from = at
  while (from > 0 && at - from < REACH && !end.test(text[from - 1])) from--
  let to = at
  while (to < text.length && to - at < REACH && !end.test(text[to])) to++
  return { from, to }
}

/** The rest of the stretch that the analysis of the whole line looks at in one go, so that the same words come out of a sentence alone. */
export function aroundOf(text: string, { from, to }: { from: number; to: number }): { before: string; after: string } {
  const before = text.slice(Math.max(0, from - REACH), from)
  const after = text.slice(to, to + REACH)
  return { before: /[^\s、。]*$/.exec(before)![0], after: /^[^\s、。]*[、。]?/.exec(after)![0] }
}

/** The character next to the pointer, also when the pointer is only near it. `at`: in all the text of the root. */
function caretAt(x: number, y: number, target: Element | null): { root: HTMLElement; text: string; pieces: Piece[]; piece: Piece; offset: number; reading: boolean } | null {
  const root = target?.closest<HTMLElement>('[data-scan]')
  if (!root || !target || target.closest('[data-no-scan]')) return null
  const caret = document.caretPositionFromPoint(x, y)
  let node = caret?.offsetNode ?? null
  let offset = caret?.offset ?? 0
  // The reading above a kanji stands for the kanji.
  const reading = (node instanceof Element ? node : node?.parentElement)?.closest('rt')
  if (reading) {
    const base = document.createTreeWalker(reading.parentElement!, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('rt') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)).nextNode()
    if (!base) return null
    node = base
    offset = 0
  }
  if (!(node instanceof Text) || !root.contains(node)) return null
  const { text, pieces } = readText(root)
  const piece = pieces.find((p) => p.node === node)
  return piece ? { root, text, pieces, piece, offset, reading: !!reading } : null
}
/** The place in the text of a line that the pointer is nearest to, for what is done with a whole sentence. */
export function lineAt(x: number, y: number, target: Element | null): { id: string; at: number } | null {
  const c = caretAt(x, y, target)
  const id = c?.root.dataset.scanCue
  return c && id !== undefined ? { id, at: Math.min(c.piece.at + c.offset, c.text.length - 1) } : null
}

export function pointAt(x: number, y: number, target: Element | null): Pointed | null {
  const c = caretAt(x, y, target)
  if (!c) return null
  const { root, text, pieces, piece, offset, reading } = c
  const [dx, dy] = reach(root, 1, 4)
  // The caret goes between two characters; the pointer is on one of them, or beside the text.
  const hit = [offset, offset - 1].find((o) => o >= 0 && o < piece.node.data.length && (reading || rowsOf(rangesOf(pieces, piece.at + o, piece.at + o + 1)).some((r) => x >= r.left - dx && x <= r.right + dx && y >= r.top - dy && y <= r.bottom + dy)))
  if (hit === undefined) return null
  const all = piece.at + hit
  if (!/[\p{L}\p{N}々〆ー]/u.test(text[all])) return null
  const s = sentenceAt(text, all)
  return { root, text: text.slice(s.from, s.to), at: all - s.from, from: s.from, pieces, ...aroundOf(text, s) }
}
