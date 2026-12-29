/** How words with several readings are read in a line, as places in its text. The text is on one row, a space for each line break. */
import type { Cue, Reading } from './types'

export const flat = (text: string): string => text.replace(/\s*\n\s*/g, ' ')

/** Those that hold for this text; a word that is no longer where it was has none. */
export const fitting = (readings: Reading[], text: string): Reading[] => readings.filter((r) => text.startsWith(r.text, r.at))

/** Those of a piece of the line. from: where the piece begins; for a piece that is longer than the line, a negative number. */
export function shifted(readings: Reading[] | undefined, from: number, piece: string): Reading[] {
  return fitting((readings ?? []).map((r) => ({ ...r, at: r.at - from })).filter((r) => r.at >= 0), piece)
}

/** What was put right by hand goes before what was heard. */
export const joined = (hand: Reading[], ear: Reading[]): Reading[] =>
  [...hand, ...ear.filter((e) => !hand.some((h) => e.at < h.at + h.text.length && h.at < e.at + e.text.length))].sort((a, b) => a.at - b.at)

/** The readings to use for a line. Without listening, only what was put right by hand counts. */
export const readingsOf = (cue: Pick<Cue, 'readings'> | undefined, listening: boolean): Reading[] | undefined => {
  const all = listening ? cue?.readings : cue?.readings?.filter((r) => r.by === 'hand')
  return all?.length ? all : undefined
}
