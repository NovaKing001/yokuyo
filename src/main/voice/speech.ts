import type { Cue, SaidMora, VoicePhrase } from '@shared/types'
import { parseWav, wavHeader } from '../media/wav'

/** What VOICEVOX writes and wants back; the fields it adds are passed on untouched. */
export interface AccentPhrase {
  moras: { text: string; [k: string]: unknown }[]
  accent: number
  pause_mora?: unknown
  [k: string]: unknown
}

/** One sentence after the other, each with its closing marks. */
export function sentences(text: string): string[] {
  return (text.normalize('NFC').match(/[^。！？!?\n]+[。！？!?]*[」』）)]*/g) ?? []).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s))
}

export const phraseView = (p: AccentPhrase): VoicePhrase => ({ morae: p.moras.map((m) => m.text), accent: p.accent, ...(p.pause_mora ? { pause: true } : {}) })

/** The phrases with the learner's accents; null when they don't belong to these phrases. */
export function withAccents(phrases: AccentPhrase[], accents: number[] | undefined): AccentPhrase[] | null {
  if (accents?.length !== phrases.length || !accents.every((a, i) => Number.isInteger(a) && a >= 1 && a <= phrases[i].moras.length)) return null
  return phrases.map((p, i) => ({ ...p, accent: accents[i] }))
}

/** High and low as the textbooks draw them: low at first, high up to the accent, low after it. */
export function saidMorae(phrases: AccentPhrase[]): SaidMora[] {
  return phrases.flatMap(({ moras, accent }) => moras.map((m, i) => ({
    kana: m.text,
    high: accent === 1 ? i === 0 : i > 0 && i < accent,
    // all of them means that the voice stays up
    ...(i + 1 === accent && accent < moras.length ? { dropAfter: true } : {}),
  })))
}

export const audioQuery = (accent_phrases: AccentPhrase[]) => ({
  accent_phrases, speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
  prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 24000, outputStereo: false,
})

const LEAD = 0.15
const GAP = 0.6
const LOUD = 0.6

/** Puts the sentences into one recording at an even loudness, with a line for each. */
export function joinSpeech(parts: { text: string; wav: Buffer; said: SaidMora[] }[]): { wav: Buffer; cues: Cue[]; durationSec: number } {
  const sounds = parts.map(({ wav }) => {
    const info = parseWav(wav, wav.length)
    if (!info || info.bits !== 16 || info.channels !== 1) throw new Error('Unexpected sound from the voice')
    return { rate: info.sampleRate, samples: new Int16Array(wav.buffer.slice(wav.byteOffset + info.dataOffset, wav.byteOffset + info.dataOffset + (info.dataBytes & ~1))) }
  })
  const rate = sounds[0].rate
  const peak = sounds.reduce((m, s) => s.samples.reduce((a, v) => Math.max(a, Math.abs(v)), m), 1)
  const gain = Math.min(4, (LOUD * 32767) / peak)
  const lead = Math.round(LEAD * rate)
  const gap = Math.round(GAP * rate)
  const out = new Int16Array(lead * 2 + sounds.reduce((n, s) => n + s.samples.length, 0) + gap * (sounds.length - 1))
  const cues: Cue[] = []
  const ms = (n: number): number => Math.round((n / rate) * 1000) / 1000
  let at = lead
  sounds.forEach(({ samples }, i) => {
    for (let k = 0; k < samples.length; k++) out[at + k] = Math.round(samples[k] * gain)
    cues.push({ id: `v${i}`, start: ms(at), end: ms(at + samples.length), text: parts[i].text, said: parts[i].said })
    at += samples.length + gap
  })
  return { wav: Buffer.concat([wavHeader(out.byteLength, rate), Buffer.from(out.buffer)]), cues, durationSec: out.length / rate }
}
