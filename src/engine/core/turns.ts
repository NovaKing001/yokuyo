/** Speaking along: how long the recording of one line runs. Pure, so that it can be tested without a microphone. */
import type { LivePitchFrame } from '@shared/types'

/** A recording starts this long before its line and lasts at least this long after it, in seconds of real time. */
export const LEAD = 0.4
export const TAIL = 0.45
/** What stopping and handing the microphone session on may take. */
const HANDOVER = 0.25
/** A learner who is still talking gets at most this much longer. */
const PATIENCE = 2.5
/** As long as this without a voice, and the line is over. */
const PAUSE = 0.3

export interface Turn {
  /** now, on the media clock */
  t: number
  /** end of the line, on the media clock */
  end: number
  /** start of the next line and of the one after it */
  next?: number
  afterNext?: number
  /** microphone sessions taking turns: with two, the line after next needs this one back */
  sessions: number
  rate: number
  /** live frames of this recording, whose t = 0 was at media time `mediaAt` */
  frames: LivePitchFrame[]
  mediaAt: number
  latencySec: number
  noiseDb: number
}

const spoken = (f: LivePitchFrame, noiseDb: number) => (f.hz > 0 && f.confidence > 0.4 && f.rmsDb > -58) || f.rmsDb > Math.max(noiseDb + 7, -54)

/** Should the recording go on? True up to a short tail after the line, and then while the learner is still in the middle of it. */
export function keepRecording(o: Turn): boolean {
  const { t, end, rate, frames } = o, two = o.sessions > 1
  // With only one session, the next line needs room as soon as this one is over.
  const tail = end + (two ? TAIL : Math.min(TAIL, Math.max(0, (o.next ?? Infinity) - end - 0.1))) * rate
  if (t < tail) return true
  const wanted = two ? o.afterNext : o.next
  if (t >= Math.min(end + PATIENCE * rate, (wanted ?? Infinity) - (LEAD + HANDOVER) * rate) || !frames.length) return false
  // A pause at the end of the line means it was finished, also when the voice has gone on to the next one since.
  let voice = -Infinity
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i], at = o.mediaAt + (f.t - o.latencySec) * rate
    if (!spoken(f, o.noiseDb)) continue
    if ((voice === -Infinity ? frames[frames.length - 1].t : voice) - f.t >= PAUSE) return false
    voice = f.t
    if (at < end - PAUSE * rate) return true
  }
  return false
}
