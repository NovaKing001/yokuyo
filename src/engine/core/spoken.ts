/** When each kana of a line is said, for videos that are only watched: from the sound, without the pitch model. */
import type { CueWord, LineText, MoraTiming, SpokenTimes } from '@shared/types'
import { alignLine } from './align'
import { SR } from './dsp'
import { phoneMap } from './phones'
import { voicing } from './voicing'

/** Below this the sound says something else than the text. Of 184 recorded sentences all fitted better, and of as many wrong ones 98 in 100 worse. */
const FITS = 0.15
/** seconds per kana nobody speaks slower than for long: a line that stays much longer is mostly silence */
const SLOW = 0.14

/** The times that came with the subtitles. A word begins and ends where they say; the kana inside share its time. */
export function timesFromWords(line: LineText, words: CueWord[]): MoraTiming[] | null {
  const bare = (s: string) => s.replace(/\s+/g, '')
  const at: { start: number; end: number }[] = []
  let all = ''
  for (const w of words) {
    const chars = bare(w.text), n = chars.length, step = (w.end - w.start) / (n || 1)
    all += chars
    for (let i = 0; i < n; i++) at.push({ start: w.start + i * step, end: w.start + (i + 1) * step })
  }
  if (!all || all !== bare(line.text)) return null
  const out: MoraTiming[] = []
  let c = 0
  for (const t of line.tokens) {
    const n = bare(t.surface).length, from = at[c]?.start, to = at[c + n - 1]?.end
    c += n
    for (let i = 0; i < t.moraCount; i++) {
      if (from === undefined || to === undefined) return null
      out.push({ start: from + (i * (to - from)) / t.moraCount, end: from + ((i + 1) * (to - from)) / t.moraCount })
    }
  }
  return out.length === line.morae.length ? out : null
}

/** Nothing to go by but the subtitle's own times. */
export function guessTimes(line: LineText, start: number, end: number): MoraTiming[] {
  const step = Math.min((end - start) / Math.max(1, line.morae.length), SLOW)
  return line.morae.map((_, i) => ({ start: start + i * step, end: start + (i + 1) * step }))
}

export interface SpokenInput {
  line: LineText
  start: number
  end: number
  /** 16 kHz sound that starts at `from`: the line and a little on both sides, as subtitles are rarely exact */
  sound?: { samples: Float32Array; from: number }
  words?: CueWord[]
  /** the word times were made by hand, as in karaoke, and go before the sound */
  exact?: boolean
}
export function spokenTimes({ line, start, end, sound, words, exact }: SpokenInput): SpokenTimes {
  if (!line.morae.length) return { timings: [], by: 'guess' }
  const given = words && timesFromWords(line, words)
  if (given && exact) return { timings: given, by: 'words' }
  if (sound && sound.samples.length > SR * 0.2) {
    const { samples, from } = sound, sec = samples.length / SR
    const { timings, fit } = alignLine(line, phoneMap(voicing(samples), 0, sec, samples), given ? words.map((w) => ({ ...w, start: w.start - from, end: w.end - from })) : undefined)
    if (fit > FITS) return { timings: timings.map((m) => ({ start: m.start + from, end: m.end + from })), by: 'sound' }
  }
  return given ? { timings: given, by: 'words' } : { timings: guessTimes(line, start, end), by: 'guess' }
}
