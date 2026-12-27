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
