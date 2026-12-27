import type { SaidMora } from './types'

/** The voices of VOICEVOX Nemo whose pitch follows the accent most clearly. The numbers are VOICEVOX's own. */
export const VOICES = [
  { style: 10005, name: 'Woman 1' },
  { style: 10006, name: 'Woman 2' },
  { style: 10003, name: 'Woman 3' },
  { style: 10001, name: 'Man 1' },
  { style: 10002, name: 'Man 2' },
] as const
export const voiceStyle = (n: unknown): number => VOICES.find((v) => v.style === n)?.style ?? VOICES[0].style
export const voiceName = (style: number): string => VOICES.find((v) => v.style === style)?.name ?? 'Voice'

/** Everything the voice can say at once. */
export const MAX_TEXT = 300

/** High and low as the textbooks draw them: low at first, high up to the accent, low after it. */
export function saidPhrase(kana: string[], accent: number): SaidMora[] {
  return kana.map((k, i) => ({
    kana: k,
    high: accent === 1 ? i === 0 : i > 0 && i < accent,
    // all of them means that the voice stays up
    ...(i + 1 === accent && accent < kana.length ? { dropAfter: true } : {}),
  }))
}
