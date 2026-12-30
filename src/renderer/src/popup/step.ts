import { engine } from '@/lib/engine'
import { lineReadings } from '@/lib/readings'
import { wordHeads } from '@/lib/known'
import { useApp } from '@/store/app'
import { shifted } from '@shared/readings'
import { wordIn } from './open'
import { pointAt, rangesAt, readText, rowsOf, sentenceAt } from './point'
import { pointer, underPointer } from './pointer'
import { getHost, usePopup } from './store'

/** Where the words of a text begin, without particles and endings: whoever goes from word to word doesn't want to stop at は. */
async function wordStarts(root: HTMLElement, text: string, near: number): Promise<number[]> {
  const s = sentenceAt(text, Math.max(0, Math.min(near, text.length - 1)))
  const part = text.slice(s.from, s.to)
  const id = root.dataset.scanCue
  const line = id === undefined ? undefined : getHost()?.cue(id, s.from)
  const read = await engine.analyzeText(part, false, line && shifted(lineReadings(line), s.from - (line.from ?? 0), part))
  const heads = new Set(wordHeads(read))
  const out: number[] = []
  let at = 0
  read.tokens.forEach((t, i) => {
    // Spaces between words are in no token.
    const here = part.indexOf(t.surface, at)
    if (here >= 0) at = here
    if (heads.has(i)) out.push(s.from + at)
    at += t.surface.length
  })
  return out
}
/** The start of the first word at or after `from`, or of the last one before `to`, sentence by sentence. */
async function findStart(root: HTMLElement, text: string, by: 1 | -1, edge: number, tried: Set<number>): Promise<number | null> {
  for (let at = by > 0 ? edge : edge - 1; at >= 0 && at < text.length;) {
    const { from, to } = sentenceAt(text, at)
    const starts = (await wordStarts(root, text, at)).filter((s) => !tried.has(s) && (by > 0 ? s >= edge : s < edge))
    const found = by > 0 ? starts[0] : starts.at(-1)
    if (found !== undefined) return found
    at = by > 0 ? Math.max(to, at) + 1 : from - 1
  }
  return null
}
/** The next text on the page that has words, such as the next paragraph. Not from one line of a list to the other: there each line is a place in the video. */
function besides(root: HTMLElement, by: 1 | -1): HTMLElement | undefined {
  if (useApp.getState().route.name !== 'read') return undefined
  const all = [...document.querySelectorAll<HTMLElement>('[data-scan][data-scan-cue]')]
  return all[all.indexOf(root) + by]
}
const seen = (rows: DOMRect[]): boolean => rows.some((r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)

/** The word that was opened by a key, and where the pointer rested then: Shift alone looks up what is under the pointer, and is also part of these keys. */
let rested: { x: number; y: number } | null = null
export const steppedHere = (): boolean => !!rested && rested.x === pointer.x && rested.y === pointer.y && usePopup.getState().stack.length > 0

let busy = false
/** Opens the word after the one that is open, or before it. With none open it begins at the pointer, or at the start of the line. */
async function step(by: 1 | -1): Promise<void> {
  const { stack, aim } = usePopup.getState()
  const top = stack.at(-1) ?? aim?.now
  const depth = Math.max(0, stack.length - 1)
  let root: HTMLElement | undefined
  let edge = 0
  if (top) {
    const { scan } = top.found[top.pick]
    root = top.where.root
    edge = top.where.from + (by > 0 ? scan.to : scan.from)
  } else {
    const where = pointAt(pointer.x, pointer.y, underPointer())
    root = where?.root ?? document.querySelector<HTMLElement>('.watch-line[data-scan], .lyric-line[data-scan]') ?? [...document.querySelectorAll<HTMLElement>('.rd-flow [data-scan-cue]')].find((e) => seen([...e.getClientRects()]))
    if (!root) return
    edge = where ? where.from + where.at : by > 0 ? 0 : readText(root).text.length
  }
  // Words that nothing can be said about are passed over, but not without end.
  const tried = new Set<number>()
  for (let n = 0; root?.isConnected && n < 12; n++) {
    const { text } = readText(root)
    const at = await findStart(root, text, by, edge, tried)
    if (at === null) {
      root = besides(root, by)
      if (root) edge = by > 0 ? 0 : readText(root).text.length
      tried.clear()
      continue
    }
    tried.add(at)
    const found = await wordIn(root, at, [])
    if (!found) continue
    const { scan } = found.found[found.pick]
    // A phrase may begin before this word and hold the one that is open.
    if (root === top?.where.root && found.where.from + scan.from === top.where.from + top.found[top.pick].scan.from && scan.to === top.found[top.pick].scan.to) continue
    if (!seen(rowsOf(rangesAt(found.where, scan.from, scan.to)))) return // on the next page
    rested = { x: pointer.x, y: pointer.y }
    usePopup.getState().show(depth, found, true)
    return
  }
}
export function stepWord(by: 1 | -1): void {
  if (busy || !useApp.getState().settings.popupDictionary) return
  busy = true
  step(by).catch(useApp.getState().fail).finally(() => { busy = false })
}
/** For every screen where words can be opened. */
export const stepKeys = { wordNext: () => stepWord(1), wordBefore: () => stepWord(-1) }
