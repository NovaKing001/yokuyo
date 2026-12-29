import type { Cue } from '@shared/types'
import { cleanCueText } from './clean'
import { decodeText } from './decode'
import { parseSubtitles, type RawCue } from './parse'
import { phrasesFromWords } from './phrases'

export * from './clean'
export { decodeText } from './decode'
export { parseSubtitles } from './parse'
export { srtName, toSrt } from './write'

/** The text of a file that can say how its lines look, for keeping it beside them. */
export function styledText(bytes: Uint8Array, filename: string): string | undefined {
  const text = decodeText(bytes)
  return parseSubtitles(text, filename).format === 'ass' ? text : undefined
}

export const SUBTITLE_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa', 'json3']

const ms = (t: number): number => Math.round(t * 1000) / 1000

/** Sorted, non-overlapping where that makes sense, duplicates merged, with ids that stay the same between runs. */
export function tidyCues(raw: RawCue[]): Cue[] {
  const list = raw
    .map((c) => ({ ...c, text: cleanCueText(c.text) }))
    .filter((c) => c.text && Number.isFinite(c.start) && c.end > c.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const out: RawCue[] = []
  for (const c of list) {
    const prev = out.at(-1)
    if (prev) {
      // one line cut in two; phrases with word times are really said twice
      if (prev.text === c.text && !c.words && c.start - prev.end < 0.15 && c.end - prev.start < 8) {
        prev.end = Math.max(prev.end, c.end)
        continue
      }
      if (Math.abs(prev.start - c.start) < 0.05 && Math.abs(prev.end - c.end) < 0.05) {
        prev.text += `\n${c.text}` // two people at once
        delete prev.words
        continue
      }
      if (prev.end > c.start && c.start - prev.start >= 0.3) prev.end = c.start
    }
    out.push({ ...c })
  }
  const used = new Set<string>()
  return out.map((c) => {
    let id = `c${Math.round(c.start * 1000)}`
    while (used.has(id)) id += 'b'
    used.add(id)
    const words = c.words
      ?.filter((w) => w.start < c.end)
      .map((w) => ({ text: w.text, start: ms(w.start), end: ms(Math.min(w.end, c.end)) }))
    return { id, start: ms(c.start), end: ms(c.end), text: c.text, ...(words && words.length > 1 && wordsMatch(words, c.text) ? { words } : {}) }
  })
}

/** Word timings are only useful while they still spell the cleaned line. */
function wordsMatch(words: { text: string }[], text: string): boolean {
  const bare = (s: string): string => s.replace(/\s/g, '')
  return bare(words.map((w) => w.text).join('')) === bare(text)
}

export function readSubtitles(bytes: Uint8Array, filename: string): Cue[] {
  const file = parseSubtitles(decodeText(bytes), filename)
  return tidyCues(file.automatic && file.cues.some((c) => c.words) ? phrasesFromWords(file.cues) : file.cues)
}
