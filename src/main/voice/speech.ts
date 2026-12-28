import type { Cue, SaidMora, VoicePhrase, VoiceWord } from '@shared/types'
import { saidPhrase } from '@shared/voices'
import { sameSound } from '@engine/text/said'
import { splitMorae, toKata } from '@engine/text/kana'
import { UserError } from '../errors'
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

// ───────── one word of the dictionary ─────────
/** Exactly what a word may hold, whatever was sent. */
export function cleanWord(w: VoiceWord): VoiceWord {
  const kana = String(w?.kana ?? '').normalize('NFC').slice(0, 40)
  const n = splitMorae(kana).length
  if (!/^[ぁ-ゖァ-ヺー]+$/.test(kana) || !n) throw new UserError('This word can’t be said.')
  return { word: String(w.word || kana).replace(/\s+/g, '').slice(0, 40), kana, accent: Number.isInteger(w.accent) && w.accent >= 0 && w.accent <= n ? w.accent : 0, particle: !!w.particle }
}
export const wordText = (w: VoiceWord): string => w.word + (w.particle ? 'が' : '')

/**
 * The word as one accent phrase that falls where the dictionary says.
 * `written` is what the voice makes of the word as it is written, `spelled` of its kana: the first knows that
 * おもう has two vowels and とう a long one, but it can read the kanji in another way.
 */
export function wordPhrase({ kana, accent, particle }: VoiceWord, written: AccentPhrase[], spelled: AccentPhrase[]): AccentPhrase[] | null {
  const want = [...splitMorae(kana), ...(particle ? ['が'] : [])]
  const moras = [written, spelled].map((p) => p.flatMap((x) => x.moras)).find((m) => sameSound(want, m.map((x) => x.text)))
  const [first] = written.length ? written : spelled
  // for the voice, all of them means that it stays up
  return moras ? [{ ...first, moras, accent: accent || want.length, pause_mora: null }] : null
}
/** The kana for the voice to spell. */
export const spelledWord = (w: VoiceWord): string => toKata(w.kana) + (w.particle ? 'ガ' : '')

export const saidMorae = (phrases: AccentPhrase[]): SaidMora[] => phrases.flatMap(({ moras, accent }) => saidPhrase(moras.map((m) => m.text), accent))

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
