import type { LineText, MediaItem, PitchTrack, SubtitleTrack } from '@shared/types'
import { useApp } from '@/store/app'
import { engine } from './engine'
import { knownAgain } from './lines'
import { intoPhrases } from './phrasing'

/** Recordings whose pitch the Studio is working out right now, so that it isn't done twice. */
export const analyzing = new Map<string, Promise<unknown>>()

async function pitchOf(item: MediaItem, onProgress: (f: number) => void): Promise<PitchTrack> {
  await engine.init()
  await analyzing.get(item.id)?.catch(() => {})
  const saved = await window.yokuyo.analysis.load(item.id).catch(() => null)
  const ready = saved ? engine.deserializeTrack(saved) : null
  if (ready) return ready
  const track = await engine.analyzeMedia(item.analysisUrl, { durationSec: item.durationSec, onProgress: (p) => onProgress(p.fraction) })
  window.yokuyo.analysis.save(item.id, engine.serializeTrack(track)).catch(() => {})
  return track
}

/** Whisper leaves stray spaces inside its sentences. A phrase of Japanese has no use for them. */
const tidy = (text: string) => text.replace(/(?<=[ぁ-ゖァ-ヺー一-龯々])[ 　]+(?=[ぁ-ゖァ-ヺー一-龯々])/g, '')

let turn: Promise<unknown> = Promise.resolve()
/** Cuts the lines of a track into natural phrases. The result replaces the lines, or goes into a track of its own. */
export function rephrase(mediaId: string, trackId: string, replace: boolean): Promise<{ item: MediaItem; trackId: string; before: number; after: number } | null> {
  const job = turn.then(async () => {
    const find = async (): Promise<[MediaItem, SubtitleTrack] | null> => {
      const item = await window.yokuyo.library.get(mediaId)
      const track = item?.subtitles.find((t) => t.id === trackId)
      return item && track && (!replace || track.toPhrase) ? [item, track] : null
    }
    const found = await find()
    if (!found) return null
    const [item, track] = found
    const tell = (progress: number) => useApp.setState({ phrasing: { mediaId, progress } })
    tell(0)
    try {
      const cues = await window.yokuyo.subtitles.cues(mediaId, trackId)
      // Mostly there already; without it, working out the pitch takes much longer than the rest.
      const pitch = await pitchOf(item, (f) => tell(f * 0.7))
      const read = (text: string): Promise<LineText | null> => engine.analyzeText(text).catch(() => null)
      const phrases = await intoPhrases(cues, {
        read,
        align: async (line, start, end, words) => engine.placeMorae(line, pitch, start, end, words, await engine.loadSamples(item.analysisUrl, start, end)),
      }, { onProgress: (f) => tell(0.7 + f * 0.3) })
      const lines = track.origin === 'whisper' ? phrases.map((c) => ({ ...c, text: tidy(c.text) })) : phrases
      const takes = await window.yokuyo.takes.list({ mediaId }).catch(() => [])
      // Edited, moved or removed meanwhile: what the learner did counts.
      const now = await find()
      if (!now || now[1].offsetMs !== track.offsetMs) return null
      const saved = await window.yokuyo.subtitles.saveCues(mediaId, replace ? track.label : `${track.label}, phrases`, track.lang, knownAgain(lines, cues, takes), replace ? trackId : undefined)
      return { ...saved, before: cues.length, after: lines.length }
    } finally { useApp.setState({ phrasing: null }) }
  })
  turn = job.catch(() => {})
  return job
}

const tried = new Set<string>()
/** Whisper leaves its new subtitles for this, also when the app was closed before it got to them. */
export function phraseWaiting(items: MediaItem[]) {
  for (const item of items) for (const t of item.subtitles) {
    if (!t.toPhrase || tried.has(t.id) || item.missing) continue
    tried.add(t.id)
    rephrase(item.id, t.id, true).then((done) => { if (done) useApp.getState().putItem(done.item) }, (e: unknown) => {
      console.error('The lines could not be cut into phrases', e)
      useApp.getState().toast(`The lines of “${item.title}” stay as Whisper wrote them. Finding the phrases didn’t work.`, 'error')
    })
  }
}
