import type { Cue, LineText, MediaItem, SpokenTimes, SubtitleTrack } from '@shared/types'
import { engine } from '@/lib/engine'

/** Subtitles are often a little early or late, so the sound around the line is looked at too. */
const AROUND = 0.3
/** The sound of a video on a server comes in pieces of this many seconds. */
export const PIECE = 60
const RATE = 16000

/** The sound of the video, a few seconds at a time. What is only on a server is fetched in pieces, and only the last few are kept. */
export class Sound {
  private pieces = new Map<number, Promise<Float32Array>>()
  private failed = 0
  constructor(private readonly item: MediaItem, private readonly fetchPiece: (from: number, sec: number) => Promise<ArrayBuffer> = (from, sec) => window.yokuyo.jellyfin.sound(item.id, from, sec)) {}

  private piece(k: number): Promise<Float32Array> {
    let p = this.pieces.get(k)
    if (!p) {
      p = this.fetchPiece(k * PIECE, PIECE).then((b) => { this.failed = 0; return Float32Array.from(new Int16Array(b), (v) => v / 32768) })
      p.catch(() => { this.failed++; if (this.pieces.get(k) === p) this.pieces.delete(k) })
    } else this.pieces.delete(k)
    // The newest is last, so that the oldest goes first.
    this.pieces.set(k, p)
    if (this.pieces.size > 3) this.pieces.delete(this.pieces.keys().next().value!)
    return p
  }
  async read(from: number, to: number): Promise<Float32Array> {
    if (!this.item.watchOnly) return engine.loadSamples(this.item.analysisUrl, from, to)
    // A server that can't do it isn't asked over and over.
    if (this.failed > 2) throw new Error('The sound can’t be read.')
    const first = Math.floor(from / PIECE), last = Math.floor(Math.max(from, to - 1e-6) / PIECE)
    const parts = await Promise.all(Array.from({ length: Math.min(3, last - first + 1) }, (_, i) => this.piece(first + i)))
    const out = new Float32Array(Math.max(0, Math.round((to - from) * RATE)))
    parts.forEach((x, i) => {
      const at = Math.round(((first + i) * PIECE - from) * RATE)
      const part = x.subarray(Math.max(0, -at), Math.max(0, out.length - at))
      out.set(part.subarray(0, Math.max(0, out.length - Math.max(0, at))), Math.max(0, at))
    })
    return out
  }
  /** Fetches the piece that is needed soon. */
  ahead(t: number) {
    if (this.item.watchOnly && this.failed <= 2 && t < this.item.durationSec) this.piece(Math.floor(t / PIECE)).catch(() => {})
  }
}

/** Word times that a program heard can be a little off. Those in karaoke subtitles were set by hand. */
export const handTimed = (t?: SubtitleTrack) => !!t && !t.timed && t.origin !== 'whisper' && t.origin !== 'youtube-auto'

/** How far a word has been said, 0 to 1. */
export function saidOf(times: SpokenTimes | null, from: number, count: number, now: number): number {
  const a = times?.timings[from], b = times?.timings[from + count - 1]
  return a && b ? Math.min(1, Math.max(0, (now - a.start) / Math.max(0.01, b.end - a.start))) : 0
}

/** When the words of each line are said. Worked out once per line, one line ahead. */
export class SpokenLines {
  private done = new Map<string, { text: LineText; times: Promise<SpokenTimes> }>()
  constructor(private readonly sound: Sound | null, private readonly byHand: boolean) {}
  of(cue: Cue, text: LineText): Promise<SpokenTimes> {
    const old = this.done.get(cue.id)
    if (old?.text === text) return old.times
    const times = this.work(cue, text)
    this.done.set(cue.id, { text, times })
    if (this.done.size > 60) this.done.delete(this.done.keys().next().value!)
    return times
  }
  private async work(cue: Cue, line: LineText): Promise<SpokenTimes> {
    const { start, end, words } = cue
    const exact = this.byHand && !!words
    const from = Math.max(0, start - AROUND)
    const samples = exact ? undefined : await this.sound?.read(from, end + AROUND).catch(() => undefined)
    return engine.spokenTimes({ line, start, end, words, exact, sound: samples && { samples, from } })
  }
  /** At once, without the sound. */
  soon(cue: Cue, line: LineText): Promise<SpokenTimes> { return engine.spokenTimes({ line, start: cue.start, end: cue.end, words: cue.words }) }
  ahead(t: number) { this.sound?.ahead(t) }
}
