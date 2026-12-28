import type { LineText } from '@shared/types'

/*
 * Whether somebody's nouns move the way the Tokyo dictionary says. Each noun of 2 to 4 kana with a particle behind it is
 * held against two melodies made from textbook rules: how Tokyo says a noun with that accent, and how Kansai usually says
 * the same noun. One word proves nothing, since feeling and emphasis move the pitch as well, so only the average of many
 * words counts. No recording went into the melodies; recordings only served to choose the limits below and to test them.
 *
 * Accents that are far from Tokyo (Kyoto, Nara, Kochi, Miyazaki, Fukui and others) are told apart from it, but not from
 * each other: that takes the words they use.
 */

type Fall = '0' | '1' | 'n' | 'o'
/** High and low as the textbooks have it, one per kana and one for the particle. */
const TOKYO_RULE = (fall: Fall, n: number) => Array.from({ length: n + 1 }, (_, i) => {
  if (fall === '1') return i === 0 ? 1 : 0
  return i > 0 && (fall === '0' || i < (fall === 'n' ? 2 : n)) ? 1 : 0
})
/** What Tokyo leaves flat is mostly high throughout in Kansai; a first high kana starts low there; later falls come after the first kana. */
const KANSAI_RULE = (fall: Fall, n: number) => Array.from({ length: n + 1 }, (_, i) => (fall === '0' ? 1 : fall === '1' ? (i === n - 1 ? 1 : 0) : i === 0 ? 1 : 0))
/** The voice reaches a height about half a kana late, and sinks a little all along. */
function sung(rule: number[]): number[] {
  const late = rule.map((v, i) => (i ? (v + rule[i - 1]) / 2 : v) - 0.2 * i)
  const mean = late.reduce((a, b) => a + b, 0) / late.length
  return late.map((v) => v - mean)
}
/** Many words are exceptions to the Kansai rule, so its melody goes only half of the way. */
const melodies = (fall: Fall, n: number): [number[], number[]] => {
  const tokyo = sung(TOKYO_RULE(fall, n))
  const kansai = sung(KANSAI_RULE(fall, n))
  return [tokyo, kansai.map((v, i) => (v + tokyo[i]) / 2)]
}
/** how far single words stray from those melodies */
const SPREAD = 0.41
/** no single word may count for more than this */
const MOST = 2.5
export const LEAST_WORDS = 40
/** Longer lines are placed on the sound too loosely to trust. */
export const LONGEST_LINE = 10
const TOKYO = 0.25
const OTHER = -0.2

export interface SpokenLine { text: LineText; /** semitones, one per mora */ heights: number[]; mediaId: string; start: number }
export interface HeardWord { surface: string; reading: string; accent: number; mediaId: string; start: number; /** above 0: more like Tokyo */ lean: number }
export type AccentVerdict = 'tokyo' | 'other' | 'unsure' | 'few'
export interface AccentCheck {
  verdict: AccentVerdict
  words: number
  lean: number
  /** words that strayed from the Tokyo accent the most, each once */
  strayed: HeardWord[]
  kansai: KansaiWords
}

const percentile = (sorted: number[], p: number) => {
  const at = (sorted.length - 1) * p
  const lo = Math.floor(at)
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (at - lo)
}
const distance = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0)

export function heardWords(lines: SpokenLine[]): HeardWord[] {
  const all = lines.flatMap((l) => l.heights.filter(Number.isFinite)).sort((a, b) => a - b)
  const range = all.length ? percentile(all, 0.85) - percentile(all, 0.15) : 0
  // A voice that hardly moves, or no voice at all, says nothing about accents.
  if (range < 0.5) return []
  return lines.flatMap(({ text, heights, mediaId, start }) => text.tokens.flatMap((t, i): HeardWord[] => {
    const n = t.moraCount
    const next = text.tokens[i + 1]
    const before = text.tokens[i - 1]
    if (t.pos !== '名詞' || t.accent === undefined || n < 2 || n > 4 || next?.pos !== '助詞' || !next.moraCount) return []
    // The parts of a compound share one accent, which isn't theirs.
    if (before?.moraCount && (before.pos === '名詞' || before.pos === '接頭詞')) return []
    const melody = melodies(t.accent === 0 ? '0' : t.accent === 1 ? '1' : t.accent === n ? 'o' : 'n', n)
    const h = heights.slice(t.moraStart, t.moraStart + n + 1)
    // A jump of an octave is a slip of the pitch tracker.
    if (h.length !== n + 1 || !h.every(Number.isFinite) || h.some((v, k) => k > 0 && Math.abs(v - h[k - 1]) > 12)) return []
    const mean = h.reduce((a, b) => a + b, 0) / h.length
    const shape = h.map((v) => ((v - mean) / range) * 2)
    const lean = (distance(shape, melody[1]) - distance(shape, melody[0])) / (3 * SPREAD * SPREAD)
    return [{ surface: t.surface, reading: t.reading, accent: t.accent, mediaId, start, lean: Math.max(-MOST, Math.min(MOST, lean)) }]
  }))
}

/** Words and endings of Kansai that hardly occur elsewhere. やろ and ええ are left out: half of western Japan says them. */
const CLUES: [string, RegExp][] = [
  ['へん', /[らかさたまばなわがせけれめえべてねげきし]へん(?!か?[なに]|化|だ|です)/],
  ['ねん', /[やてたるういん]ねん(?![にがのをもはぐね月生])/],
  ['やで', /(?<![いへ])やで(?![きはも])/],
  ['あかん', /あかん(?![ぼべ])/],
  ['ほんま', /ほんま/],
  // Everywhere in Japan 食べちゃう is short for 食べてしまう; only Kansai begins with it.
  ['ちゃう', /(?:^|[、。「\sんとはもの])ちゃう/],
  ['やん', /やん(?![わち])/],
  ['せや', /(?:^|[、。「\s])せや/],
  ['おおきに', /おおきに/],
  ['なんぼ', /なんぼ/],
  ['はる', /[てしきりいま]はる/],
]
export interface KansaiWords { likely: boolean; /** lines with at least one */ lines: number; found: string[] }
/** Of 24 speakers this picked the five from Osaka, Kyoto and Nara and no other. */
export function kansaiWords(texts: string[]): KansaiWords {
  const seen = new Map<string, number>()
  let lines = 0
  for (const text of texts) {
    const here = CLUES.filter(([, re]) => re.test(text))
    if (here.length) lines++
    for (const [name] of here) seen.set(name, (seen.get(name) ?? 0) + 1)
  }
  const found = [...seen].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  return { likely: lines >= 5 && found.length >= 3 && lines / texts.length >= 0.05, lines, found }
}

/** `texts`: every subtitle line, also those too long to measure. */
export function checkAccent(lines: SpokenLine[], texts: string[]): AccentCheck {
  const words = heardWords(lines)
  const lean = words.length ? words.reduce((sum, w) => sum + w.lean, 0) / words.length : 0
  const verdict: AccentVerdict = words.length < LEAST_WORDS ? 'few' : lean > TOKYO ? 'tokyo' : lean < OTHER ? 'other' : 'unsure'
  const byWord = new Map<string, HeardWord[]>()
  for (const w of words) byWord.set(`${w.surface}|${w.reading}`, [...(byWord.get(`${w.surface}|${w.reading}`) ?? []), w])
  const strayed = [...byWord.values()]
    .map((all) => ({ ...all.reduce((a, b) => (b.lean < a.lean ? b : a)), lean: all.reduce((sum, w) => sum + w.lean, 0) / all.length }))
    .filter((w) => w.lean < -0.8).sort((a, b) => a.lean - b.lean).slice(0, 8)
  return { verdict, words: words.length, lean, strayed, kansai: kansaiWords(texts) }
}
