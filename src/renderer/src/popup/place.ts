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

/** `width` and `height`: what the pop-up would like to have. `most`: the height the user allows it. `was`: the side it is on already, true above. `later`: the height it may still get, when a picture is on its way. `under`: something to read stands right under the line, such as its translation. */
export function placeAt(rows: Box[], width: number, height: number, view: { width: number; height: number }, vertical: boolean, most = USUAL, was?: boolean, later = height, under = false): Place & { up?: boolean } {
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
  // Above a subtitle, below a word in a text: wherever it fits. Above too if it would cover the translation.
  const wants = Math.min(Math.max(height, later), limit)
  const up = was ?? ((under && above >= wants) || (below < wants && above > below))
  const maxHeight = Math.max(LEAST, Math.min(limit, up ? above : below))
  return { left: inside(rows[0].left - 12, view.width - width), top: up ? word.top - Math.min(height, maxHeight) - 8 : word.bottom + 8, maxHeight, up }
}

/** The most room a picture takes, in rem (styles/pictures.css and watch.css): small ones stand beside the text and make it narrower. */
const PICTURE = { small: { width: 9.1, height: 11 }, wide: 15.5 }
/** How much higher a definition gets when its picture arrives. `text`: how much room the text has now. */
export function pictureRoom(text: { width: number; height: number }, wide: boolean, rem: number): number {
  if (wide) return PICTURE.wide * rem
  const w = Math.min(PICTURE.small.width * rem, text.width * 0.4)
  const high = PICTURE.small.height * rem
  return Math.max(high, text.height + (w * high) / Math.max(1, text.width)) - text.height
}
