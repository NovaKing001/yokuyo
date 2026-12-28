/** The height, liveliness and pace of a voice: what makes a speaker sound like themselves, apart from the melody of a sentence. */
import type { Cue, PitchTrack, VoiceProfile } from '@shared/types'
import { clamp, hzToSt, median, quantile, stToHz } from './dsp'
import { semitoneFrames, sliceTrack } from './track'

/** Up to this many semitones apart, a learner is asked to come to the speaker's real height. */
const REACH = 7
/**
 * Whole octaves, in semitones, that the learner stays away from the speaker.
 * `apart`: the learner's usual height minus the speaker's. A melody an octave lower is still the same melody,
 * while a voice forced seven semitones out of its place is no use to anyone.
 */
export function octaveShift(apart: number): number {
  return Math.abs(apart) <= REACH ? 0 : 12 * Math.sign(apart) * Math.max(1, Math.round(Math.abs(apart) / 12))
}

/** Seconds of [start, end) that are spent speaking: without the silence around the voice and longer pauses inside it. */
export function speakingTime(track: PitchTrack, start: number, end: number): number {
  const { hz, hopSec } = sliceTrack(track, start, end)
  let from = -1, last = -1, sum = 0
  for (let i = 0; i < hz.length; i++) {
    if (!(hz[i] > 0)) continue
    // A voiceless consonant or a small っ is part of speaking, a breath is not.
    if (from >= 0 && (i - last) * hopSec > 0.3) { sum += last + 1 - from; from = i }
    if (from < 0) from = i
    last = i
  }
  return from < 0 ? 0 : (sum + last + 1 - from) * hopSec
}

/**
 * The voice in a recording. Only what is said in `lines` counts when there are any, which leaves out music between them.
 * `morae`: how many kana each line has. Null when there is too little voice to say anything.
 */
export function voiceProfile(track: PitchTrack, lines: Pick<Cue, 'start' | 'end'>[], morae: (number | undefined)[] = []): VoiceProfile | null {
  const parts = lines.length ? lines.map((l) => sliceTrack(track, l.start, l.end)) : [track]
  const levels: number[] = [], reach: number[] = [], paces: number[] = []
  let frames = 0
  for (const [i, p] of parts.entries()) {
    const st = [...semitoneFrames(p)].filter((v) => !Number.isNaN(v))
    if (st.length * p.hopSec < 0.4) continue
    frames += st.length
    levels.push(median(st))
    // Very long parts are not one sentence, so their reach is that of the whole recording.
    reach.push(quantile(st, 0.9) - quantile(st, 0.1))
    const n = morae[i], sec = n && n >= 5 ? speakingTime(track, lines[i].start, lines[i].end) : 0
    // Far outside of what people can say: the subtitle doesn't fit the sound.
    if (n && sec > 0.4 && n / sec > 2 && n / sec < 16) paces.push(n / sec)
  }
  const voiced = frames * track.hopSec
  if (voiced < 1.5) return null
  return { hz: stToHz(median(levels)), range: median(reach), ...(paces.length >= 3 || (paces.length && lines.length < 6) ? { pace: median(paces) } : {}), voiced }
}

/** One voice out of several recordings. Longer ones weigh more, up to five minutes, so that one film doesn't decide alone. */
export function joinProfiles(all: VoiceProfile[]): VoiceProfile | null {
  if (!all.length) return null
  const mean = (list: VoiceProfile[], f: (p: VoiceProfile) => number) => {
    const w = list.map((p) => clamp(p.voiced, 1, 300))
    return list.reduce((s, p, i) => s + f(p) * w[i], 0) / w.reduce((a, b) => a + b, 0)
  }
  const paced = all.filter((p) => p.pace)
  return { hz: stToHz(mean(all, (p) => hzToSt(p.hz))), range: mean(all, (p) => p.range), ...(paced.length ? { pace: mean(paced, (p) => p.pace!) } : {}), voiced: all.reduce((s, p) => s + p.voiced, 0) }
}
