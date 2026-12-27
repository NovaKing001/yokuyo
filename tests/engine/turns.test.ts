import { describe, expect, it } from 'vitest'
import { keepRecording, type Turn } from '../../src/engine/core/turns'
import type { LivePitchFrame } from '../../src/shared/types'

/** Frames every 16 ms for a voice heard during the given spans of the recording, up to `now`. */
const frames = (now: number, ...voice: [number, number][]): LivePitchFrame[] => Array.from({ length: Math.floor(now / 0.016) }, (_, i) => {
  const t = i * 0.016, on = voice.some(([a, b]) => t >= a && t < b)
  return { t, hz: on ? 180 : 0, confidence: on ? 0.9 : 0, rmsDb: on ? -25 : -62 }
})
/** A line from 10 to 12 s whose recording began at 9.6; `sec` is how long that has been running. */
const at = (sec: number, voice: [number, number][], o: Partial<Turn> = {}) => {
  const rate = o.rate ?? 1, mediaAt = 10 - 0.4 * rate
  return keepRecording({ t: mediaAt + sec * rate, end: 12, sessions: 2, rate, frames: frames(sec, ...voice), mediaAt, latencySec: 0, noiseDb: -60, ...o })
}
describe('how long a line is recorded', () => {
  it('stops shortly after the line for someone who is on time', () => {
    expect(at(2.4, [[0.4, 2.4]])).toBe(true); expect(at(2.8, [[0.4, 2.4]])).toBe(true); expect(at(2.9, [[0.4, 2.4]])).toBe(false)
  })
  it('waits for someone who is still speaking, and stops when they have finished', () => {
    expect(at(3.3, [[1.2, 3.4]])).toBe(true); expect(at(3.6, [[1.2, 3.4]])).toBe(true); expect(at(3.8, [[1.2, 3.4]])).toBe(false)
  })
  it('takes a pause at the end for the end, whatever follows', () => { expect(at(2.95, [[0.4, 2.35], [2.7, 4]])).toBe(false) })
  it('does not wait for ever, and gives the microphone back to the line after next', () => {
    expect(at(4.8, [[0.4, 9]])).toBe(true); expect(at(4.95, [[0.4, 9]])).toBe(false)
    expect(at(3.2, [[0.4, 9]], { next: 12, afterNext: 13.6 })).toBe(true); expect(at(3.4, [[0.4, 9]], { next: 12, afterNext: 13.6 })).toBe(false)
  })
  it('makes room for the next line at once when there is only one session', () => {
    expect(at(2.45, [[0.4, 9]], { sessions: 1, next: 12.1 })).toBe(false)
    expect(at(3.2, [[0.4, 9]], { sessions: 1, next: 13.6 })).toBe(true); expect(at(3.4, [[0.4, 9]], { sessions: 1, next: 13.6 })).toBe(false)
  })
  it('counts in real time while the original is slowed down', () => {
    // 2 s of media take 4 s at half speed
    expect(at(4.8, [[0.4, 4.3]], { rate: 0.5 })).toBe(true); expect(at(4.9, [[0.4, 4.3]], { rate: 0.5 })).toBe(false)
    expect(at(5.5, [[1, 5.6]], { rate: 0.5 })).toBe(true); expect(at(5.95, [[1, 5.6]], { rate: 0.5 })).toBe(false)
  })
  it('stops when nothing was heard', () => { expect(at(2.9, [])).toBe(false); expect(at(2.9, [[0.4, 9]], { frames: [] })).toBe(false) })
})
