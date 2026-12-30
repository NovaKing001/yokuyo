import { useEffect } from 'react'
import { useKnownWords } from '@/known/marks'
import { useApp } from '@/store/app'
import { aroundOf, rangesAt, readText, sentenceAt, type Pointed } from './point'
import { pointer } from './pointer'
import { getHost, lookUpAt, usePopup, type Aim, type Open } from './store'

const frame = () => new Promise((r) => requestAnimationFrame(r))

/** The word around a character of a text, as a pop-up shows it. */
export async function wordIn(root: HTMLElement, at: number, names: string[]): Promise<Omit<Open, 'id'> | null> {
  const all = readText(root)
  if (at < 0 || at >= all.text.length) return null
  const s = sentenceAt(all.text, at)
  const where: Pointed = { root, text: all.text.slice(s.from, s.to), at: at - s.from, from: s.from, pieces: all.pieces, ...aroundOf(all.text, s) }
  const found = await lookUpAt(where)
  if (!found.length) return null
  const own = found.findIndex(({ scan, entry }) => names.includes(scan.word) || names.includes(scan.of ?? '') || names.includes(entry.word.word))
  const cue = root.dataset.scanCue
  return { found, pick: Math.max(0, own), where, cue: cue === undefined ? undefined : getHost()?.cue(cue, at) }
}

/** Makes a word the one that keys are for, without the pointer, and opens it if asked to. Returns what ends that.
 *  `at`: where the word is in the text of the root; `names`: how it is written, to choose it over a longer phrase around it. */
export function aimAt(root: HTMLElement, at: number, names: string[], open: boolean): () => void {
  let still = true
  let own: number | null = null
  const aim: Aim = { word: wordIn(root, at, names), now: null, x: pointer.x, y: pointer.y }
  usePopup.setState({ aim })
  const go = async () => {
    const now = await aim.word
    if (!now || !still) return
    usePopup.setState({ aim: { ...aim, now } })
    if (!open) return
    // In the full screen the line moves up a little when the video stops.
    await frame()
    await frame()
    await Promise.allSettled((root.parentElement?.getAnimations() ?? []).map((a) => a.finished))
    // Whoever points at a word meanwhile has chosen that one.
    if (!still || !root.isConnected || usePopup.getState().stack.length) return
    usePopup.getState().show(0, now, true)
    own = usePopup.getState().stack[0].id
  }
  go().catch(useApp.getState().fail)
  return () => {
    still = false
    usePopup.setState({ aim: null })
    const { stack, close } = usePopup.getState()
    if (own !== null && stack[0]?.id === own) close()
  }
}

/** Shows which word that is, while no pop-up does. */
export function useAimMark(): void {
  const word = usePopup((s) => (s.stack.length ? null : s.aim?.now ?? null))
  const words = useKnownWords((s) => s.words) // a mark draws the line anew
  const furigana = useApp((s) => s.settings.furiganaWords) // and so does this
  useEffect(() => {
    if (!word) return
    const { scan } = word.found[word.pick]
    const ranges = rangesAt(word.where, scan.from, scan.to)
    if (ranges.length) CSS.highlights.set('aimed', new Highlight(...ranges))
    return () => void CSS.highlights.delete('aimed')
  }, [word, words, furigana])
}
