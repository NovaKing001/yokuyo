/** Words with several readings, 方 for one: the original says which one it is. */
import { flat, joined, readingsOf } from '@shared/readings'
import type { Cue, MediaItem, PitchTrack, Reading } from '@shared/types'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'

/** the longest line that is listened to, in seconds; as in engine/core/hear.ts */
const LONGEST = 20
const KANJI = /[\p{Script=Han}々〆ヶ]/u

/** The readings to give to the engine along with the text of this line. */
export const lineReadings = (cue: Pick<Cue, 'readings'> | undefined): Reading[] | undefined => readingsOf(cue, useApp.getState().settings.hearReadings)

/** Whether listening could still tell something about this line. */
export const worthHearing = (cue: Cue, track: boolean): boolean =>
  useApp.getState().settings.hearReadings && !cue.said && cue.heard !== 'full' && !(cue.heard && !track) && KANJI.test(cue.text) && cue.end - cue.start <= LONGEST

const save = (mediaId: string, cue: Cue): void => {
  window.yokuyo.subtitles.saveReadings(mediaId, { text: cue.text, start: cue.start, readings: cue.readings, heard: cue.heard }).catch((e: unknown) => console.error('The readings could not be saved', e))
}

/**
 * Listens to the line and notes in the cue itself what was heard, so that everybody who has the cue gets it. True when that changes how it is read.
 * Without a track it does without the pitch model, which is a little less exact.
 */
export async function hearLine(item: MediaItem, cue: Cue, track?: PitchTrack, sound = () => engine.loadSamples(item.analysisUrl, cue.start, cue.end)): Promise<boolean> {
  if (!worthHearing(cue, !!track)) return false
  const samples = await sound()
  if (samples.length < 3200) return false
  const hand = () => cue.readings?.filter((r) => r.by === 'hand') ?? []
  const found = await engine.hearReadings({ text: flat(cue.text), start: cue.start, end: cue.end, words: cue.words, kept: hand() }, samples, track)
  const before = JSON.stringify(cue.readings ?? [])
  cue.readings = joined(hand(), found)
  cue.heard = track ? 'full' : 'quick'
  save(item.id, cue)
  return JSON.stringify(cue.readings) !== before
}

/** The learner says how a word is read; null leaves it to Yokuyo again. It holds for every line with the same text. */
export function setReading(mediaId: string, cues: Cue[], cue: Cue, word: { at: number; text: string }, kana: string | null): Cue[] {
  const same = cues.filter((c) => c.text === cue.text)
  for (const c of same) {
    const rest = (c.readings ?? []).filter((r) => r.at !== word.at)
    c.readings = kana ? joined([...rest.filter((r) => r.by === 'hand'), { ...word, kana, by: 'hand' }], rest.filter((r) => r.by === 'ear')) : rest
    if (!kana) c.heard = undefined
    save(mediaId, c)
  }
  return same
}
