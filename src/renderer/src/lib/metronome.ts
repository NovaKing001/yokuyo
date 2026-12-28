/** When the metronome ticks. Pure, so that it can be tested without sound. */
import type { MoraTiming } from '@shared/types'
import { median } from './geometry'

export type BeatKind = 'kana' | 'steady'
export interface Beat { /** media seconds */ t: number; /** starts the line */ first: boolean }

/**
 * `kana`: one beat where the original speaker starts each kana, so it has the rhythm of real speech.
 * `steady`: an even beat at this line's usual pace, from its first kana to its last.
 */
export function beatsOf(timings: MoraTiming[], kind: BeatKind): Beat[] {
  if (!timings.length) return []
  if (kind === 'kana') return timings.map((m, i) => ({ t: m.start, first: i === 0 }))
  const from = timings[0].start
  const to = timings[timings.length - 1].end
  // The middle step leaves pauses and drawn-out endings out of the pace.
  const steps = timings.slice(1).map((m, i) => m.start - timings[i].start).filter((d) => d > 0.02)
  const step = Math.max(0.06, steps.length ? median(steps) : to - from)
  const out: Beat[] = []
  for (let i = 0; from + i * step < to - step * 0.3; i++) out.push({ t: from + i * step, first: i === 0 })
  return out.length ? out : [{ t: from, first: true }]
}

/** Beats from just after `after` up to and including `until`. */
export const beatsBetween = (beats: Beat[], after: number, until: number) => beats.filter((b) => b.t > after && b.t <= until)

/** Far above any voice and very short, so that a microphone that hears it doesn't take it for speech. */
export const TICK = { first: 4200, other: 3400, sec: 0.02 }
/** One tick, `at` on the clock of the audio context. */
export function playTick(ctx: BaseAudioContext, out: AudioNode, at: number, first: boolean, volume: number) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.frequency.value = first ? TICK.first : TICK.other
  const top = Math.max(0.0002, 0.16 * volume * (first ? 1.25 : 1))
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(top, at + 0.001)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + TICK.sec)
  osc.connect(gain).connect(out)
  osc.start(at)
  osc.stop(at + TICK.sec + 0.002)
}
