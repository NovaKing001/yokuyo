import type { Cue, MediaItem } from '@shared/types'
import { checkAccent, heardWords, LONGEST_LINE, type AccentCheck, type SpokenLine } from '@engine/core/accentcheck'
import { engine } from '@/lib/engine'
import { lineReadings } from '@/lib/readings'
import { moraHeights } from '@/lib/geometry'

/** Enough to be sure, and still done in well under a minute. */
const PLENTY = 250
/** seconds; longer ones wait until they are opened, which analyses them anyway */
const LONGEST = 3600
const pause = () => new Promise<void>((r) => setTimeout(r))

export interface SpeakerAccent extends AccentCheck {
  /** the recordings it was worked out from; those left out have no Japanese subtitles or are too long to analyse here */
  used: string[]
  /** what was on the list then, to notice new recordings */
  of: string
  at: number
}
export const listOf = (media: MediaItem[]) => media.map((m) => `${m.id}:${m.activeSubtitleId ?? ''}`).sort().join(' ')

const spoken = (cues: Cue[]) => cues.filter((c) => c.text.trim() && c.end - c.start >= 0.6 && c.end - c.start <= LONGEST_LINE)

/** Listens to what a speaker says in all their recordings. A recording that was never opened is analysed first, as opening it would. */
export async function measureAccent(media: MediaItem[], onProgress: (fraction: number) => void, signal: AbortSignal): Promise<SpeakerAccent> {
  const lines: SpokenLine[] = []
  const texts: string[] = []
  const used: string[] = []
  await engine.init()
  const each = Math.ceil(PLENTY / Math.max(1, media.length))
  for (const [k, item] of media.entries()) {
    signal.throwIfAborted()
    const track = item.subtitles.find((t) => t.id === item.activeSubtitleId)
    const cues = track ? await window.yokuyo.subtitles.cues(item.id, track.id) : []
    if (!cues.some((c) => /[ぁ-ん]/.test(c.text))) continue
    const saved = await window.yokuyo.analysis.load(item.id).catch(() => null)
    let pitch = saved ? engine.deserializeTrack(saved) : null
    /** how much of this recording's share is done before its lines are gone through */
    let done = 0
    if (!pitch && item.durationSec <= LONGEST) {
      pitch = await engine.analyzeMedia(item.analysisUrl, { durationSec: item.durationSec, signal, onProgress: ({ fraction }) => onProgress((k + 0.8 * fraction) / media.length) })
      signal.throwIfAborted()
      window.yokuyo.analysis.save(item.id, engine.serializeTrack(pitch)).catch(() => {})
      done = 0.8
    }
    if (!pitch) continue
    used.push(item.id)
    texts.push(...cues.map((c) => c.text))
    const from: SpokenLine[] = []
    const all = spoken(cues)
    for (const [i, cue] of all.entries()) {
      signal.throwIfAborted()
      const text = await engine.analyzeText(cue.text.replace(/\s*\n\s*/g, ' '), false, lineReadings(cue))
      if (!text.tokens.some((t, j) => t.pos === '名詞' && t.accent !== undefined && text.tokens[j + 1]?.pos === '助詞')) continue
      const samples = await engine.loadSamples(item.analysisUrl, cue.start, cue.end).catch(() => undefined)
      const { points } = engine.toSemitones(pitch, cue.start, cue.end)
      if (!points.some((p) => p.st !== null)) continue
      const heights = moraHeights(points, engine.alignMorae(text, pitch, cue.start, cue.end, cue.words, samples))
      from.push({ text, heights, mediaId: item.id, start: cue.start })
      if (i % 5 === 4) {
        onProgress((k + done + (1 - done) * Math.min(1, Math.max(i / all.length, heardWords(from).length / each))) / media.length)
        await pause()
        // Placing kana on the sound takes a moment each, so stop once there is plenty.
        if (from.length > 20 && heardWords(from).length >= each) break
      }
    }
    lines.push(...from)
  }
  return { ...checkAccent(lines, texts), used, of: listOf(media), at: Date.now() }
}
