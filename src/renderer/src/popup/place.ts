/** Where the pop-up goes: next to the word, never over it. */
export interface Box { left: number; top: number; right: number; bottom: number }
export interface Place { left: number; top: number; maxHeight: number }
const EDGE = 8
/** Room for the furigana, which stand beside a column and above a row. */
const GAP = 12
const RUBY = 18
const LEAST = 120

/** The height that is usual, and how much of the window that may be. */
const USUAL = 480
const SHARE = 0.55

/** `width` and `height`: what the pop-up would like to have. `most`: the height the user allows it. `was`: the side it is on already, true above. */
export function placeAt(rows: Box[], width: number, height: number, view: { width: number; height: number }, vertical: boolean, most = USUAL, was?: boolean): Place & { up?: boolean } {
  const word: Box = { left: Math.min(...rows.map((r) => r.left)), top: Math.min(...rows.map((r) => r.top)), right: Math.max(...rows.map((r) => r.right)), bottom: Math.max(...rows.map((r) => r.bottom)) }
  const limit = Math.min(view.height * Math.min(0.9, SHARE * Math.max(1, most / USUAL)), most)
  const inside = (v: number, most: number) => Math.max(EDGE, Math.min(v, most - EDGE))
  if (vertical) {
    // Beside the column, on the left if it fits there.
    const left = word.left - GAP - width
    const right = word.right + RUBY
    if (left >= EDGE || right + width <= view.width - EDGE) {
      const h = Math.min(height, limit)
      return { left: left >= EDGE ? left : right, top: inside(rows[0].top - 24, view.height - h), maxHeight: limit }
    }
  }
  const above = word.top - 14
  const below = view.height - word.bottom - 14
  // Above a subtitle, below a word in a text: wherever it fits.
  const up = was ?? (below < Math.min(height, limit) && above > below)
  const maxHeight = Math.max(LEAST, Math.min(limit, up ? above : below))
  return { left: inside(rows[0].left - 12, view.width - width), top: up ? word.top - Math.min(height, maxHeight) - 8 : word.bottom + 8, maxHeight, up }
}
