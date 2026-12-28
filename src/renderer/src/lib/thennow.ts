import type { TakeMeta } from '@shared/types'
import { decodeWav } from './words'

/** The first and the newest kept recording of the same line or words. */
export interface ThenNow { key: string; first: TakeMeta; latest: TakeMeta; count: number }
/** Everything that was recorded at least twice, the greatest progress first. */
export function thenNow(takes: TakeMeta[]): ThenNow[] {
  const groups = new Map<string, TakeMeta[]>()
  for (const t of takes) {
    if (!t.audioUrl) continue
    // An edited line is another line.
    const key = `${t.mediaId}/${t.cueId}/${t.part ? `${t.part.from}-${t.part.to}` : ''}/${t.cueText}`
    const g = groups.get(key)
    if (g) g.push(t)
    else groups.set(key, [t])
  }
  return [...groups].flatMap(([key, g]) => {
    if (g.length < 2) return []
    g.sort((a, b) => a.createdAt - b.createdAt)
    return [{ key, first: g[0], latest: g[g.length - 1], count: g.length }]
  }).sort((a, b) => (b.latest.total - b.first.total) - (a.latest.total - a.first.total))
}

/** Heights of each kana in the original and in both takes, on the original's scale; null when the takes don't tell. */
export function heightsOf({ first, latest }: ThenNow): { kana: string[]; original: (number | null)[]; first: (number | null)[]; latest: (number | null)[] } | null {
  const [a, b] = [first.morae, latest.morae]
  if (a.length !== b.length || a.some((m, i) => m.kana !== b[i].kana)) return null
  const original = b.map((m, i) => m.refSt ?? a[i].refSt ?? null)
  if (original.filter((v) => v !== null).length < 2) return null
  const own = (morae: TakeMeta['morae']) => morae.map((m, i) => (original[i] !== null && m.deltaSt !== undefined ? original[i] + m.deltaSt : null))
  return { kana: b.map((m) => m.kana), original, first: own(a), latest: own(b) }
}

export interface LoadedTake { samples: Float32Array; sampleRate: number; from: number; to: number; peak: number }
/** A kept recording with the part of it that holds the line. */
export async function loadTake(t: TakeMeta): Promise<LoadedTake> {
  const res = await fetch(t.audioUrl!)
  if (!res.ok) throw new Error('This recording could not be played. It may have been deleted.')
  const { samples, sampleRate, durationSec, peak } = decodeWav(await res.arrayBuffer())
  if (t.offset === undefined) return { samples, sampleRate, from: 0, to: durationSec, peak }
  const from = Math.max(0, t.offset - 0.15)
  // Someone who speaks slowly is still talking when the original would be over; speaking along, the next line follows.
  const spare = t.mode === 'karaoke' ? 0.4 : 1.5
  return { samples, sampleRate, from, to: Math.min(durationSec, t.offset + (t.cueEnd - t.cueStart) / (t.rate ?? 1) + spare), peak }
}
