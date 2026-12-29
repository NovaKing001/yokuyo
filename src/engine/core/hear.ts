/** Picks the reading of a word by listening: 方 is ほう in one line and かた in the next, and only the original knows. */
import type { CueWord, LineText, PitchTrack, Reading } from '@shared/types'
import { analyze } from '../text/analyze'
import type { TextTools } from '../text/dict'
import { alignLine } from './align'
import { SR } from './dsp'
import { phoneMap } from './phones'
import { voicing } from './voicing'

/** Below this the line isn't what is being said, or it can't be made out. Lines that fit have about 1.4, over loud music 1; another text has less than 0. */
const FITS = 0.3
/** How much better another reading has to sound before it goes ahead of the usual one, as a log-likelihood. */
const SURE = 5
/** What the dictionary finds unlikely in this sentence has to be heard more clearly. */
const DOUBT = 500
/** Lines longer than this aren't one sentence, and would take long. */
export const LONGEST = 20

/**
 * x: the line's sound, 16 kHz, and nothing else. kept: readings that are settled already.
 * The words are tried one after the other, each in the line as it is by then.
 */
export function hearReadings(text: string, x: Float32Array, tools: TextTools, { kept = [], words, track }: { kept?: Reading[]; words?: CueWord[]; /** the pitch of just this stretch, when it is known: it finds a voice better, above all over music */ track?: PitchTrack } = {}): Reading[] {
  const usual = analyze(text, tools, { chosen: kept, options: true })
  const sec = x.length / SR
  if (sec > LONGEST || sec < 0.2 || !usual.options.some((o) => o.length > 1)) return []
  const map = phoneMap(track ? { ...track, startSec: 0 } : voicing(x), 0, sec, x)
  const said = (line: LineText) => alignLine(line, map, words)
  const first = said(usual.line)
  if (first.fit < FITS) return []
  const found: Reading[] = []
  let now = first.total
  usual.options.forEach((options, i) => {
    const at = usual.starts[i], word = usual.line.tokens[i].surface
    if (options.length < 2 || kept.some((k) => k.at === at)) return
    let best: Reading | undefined, top = 0, total = now
    for (const o of options.slice(1)) {
      const reading: Reading = { at, text: word, kana: o.kana, by: 'ear' }
      const t = said(analyze(text, tools, { chosen: [...kept, ...found, reading] }).line).total
      const gain = t - now - SURE - o.cost / DOUBT
      if (gain > top) { top = gain; best = reading; total = t }
    }
    if (best) { found.push(best); now = total }
  })
  return found
}
