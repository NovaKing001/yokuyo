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
/** How much of it has to fit beside a whole subtitle, in px: less is worse than covering a row. The rest is reached by scrolling. */
const ENOUGH = 200

/** `width` and `height`: what the pop-up would like to have. `most`: the height the user allows it. `was`: the side it is on already, true above. `later`: the height it may still get, when a picture is on its way. `whole`: the subtitle the word is in, with all of its rows and its translation, which should stay readable. */
export function placeAt(rows: Box[], width: number, height: number, view: { width: number; height: number }, vertical: boolean, most = USUAL, was?: boolean, later = height, whole?: Box): Place & { up?: boolean } {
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
  const wants = Math.min(Math.max(height, later), limit)
  // Clear of the whole subtitle, unless that leaves hardly any room. How much there has to be doesn't depend on what is in the pop-up, or it would jump when something opens in it.
  const enough = Math.min(limit, ENOUGH)
  const top = whole && whole.top - 14 >= enough ? Math.min(whole.top, word.top) : word.top
  // Below the last row there is only the edge of the box.
  const more = !!whole && whole.bottom - word.bottom > (rows[0].bottom - rows[0].top) * 0.6
  const bottom = more && view.height - whole.bottom - 14 >= enough ? whole.bottom : word.bottom
  const above = top - 14
  const below = view.height - bottom - 14
  // Above a subtitle, below a word in a text: wherever it fits. Above too if it would cover the next row or the translation.
  const up = was ?? ((more && above >= Math.min(wants, enough)) || (below < wants && above > below))
  const maxHeight = Math.max(LEAST, Math.min(limit, up ? above : below))
  return { left: inside(rows[0].left - 12, view.width - width), top: up ? top - Math.min(height, maxHeight) - 8 : bottom + 8, maxHeight, up }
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
