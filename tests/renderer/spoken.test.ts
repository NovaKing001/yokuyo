import { describe, expect, it } from 'vitest'
import type { MediaItem, SubtitleTrack } from '@shared/types'
import { handTimed, PIECE, saidOf, Sound } from '@/watch/spoken'

const item = { id: 'a', watchOnly: true, durationSec: 600 } as MediaItem
/** every sample holds the second it belongs to */
const server = (log: number[]) => async (from: number, sec: number) => { log.push(from); return Int16Array.from({ length: sec * 16000 }, (_, i) => from + Math.floor(i / 16000)).buffer }

describe('Sound', () => {
  it('joins the pieces of a line that lies across two', async () => {
    const log: number[] = [], s = new Sound(item, server(log))
    const x = await s.read(PIECE - 1.5, PIECE + 2)
    expect(x).toHaveLength(3.5 * 16000)
    const at = (sec: number) => Math.round(x[Math.round((sec - (PIECE - 1.5)) * 16000)] * 32768)
    expect([PIECE - 1.4, PIECE - 0.5, PIECE + 0.1, PIECE + 1.9].map(at)).toEqual([PIECE - 2, PIECE - 1, PIECE, PIECE + 1])
    await s.read(PIECE + 5, PIECE + 8)
    expect(log).toEqual([0, PIECE])
  })
  it('keeps only the last few pieces', async () => {
    const log: number[] = [], s = new Sound(item, server(log))
    for (const k of [0, 1, 2, 3, 0]) await s.read(k * PIECE + 1, k * PIECE + 2)
    expect(log).toEqual([0, 1, 2, 3, 0].map((k) => k * PIECE))
  })
  it('stops asking a server that can’t do it', async () => {
    let asked = 0
    const s = new Sound(item, async () => { asked++; throw new Error('no') })
    for (let i = 0; i < 6; i++) await s.read(1, 2).catch(() => {})
    expect(asked).toBe(3)
  })
})
it('knows which word times were made by hand', () => {
  const t = (origin: string, timed?: boolean) => handTimed({ origin, timed } as SubtitleTrack)
  expect([t('local'), t('jellyfin'), t('whisper'), t('youtube-auto'), t('local', true), handTimed(undefined)]).toEqual([true, true, false, false, false, false])
})
it('fills a word from its first kana to its last', () => {
  const times = { by: 'sound' as const, timings: [{ start: 1, end: 1.2 }, { start: 1.2, end: 1.4 }, { start: 2, end: 2.5 }] }
  expect([0.9, 1.2, 1.7].map((t) => +saidOf(times, 0, 2, t).toFixed(2))).toEqual([0, 0.5, 1])
  expect(saidOf(null, 0, 1, 5)).toBe(0)
})
