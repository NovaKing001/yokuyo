import type { DictWord, LineText } from '@shared/types'

/** What Whisper understood of a take, next to what the line says. */
export type Heard =
  | { state: 'listening' }
  | { state: 'failed' }
  | {
    state: 'done'
    text: string
    /** the words Whisper wrote; `ok` when they are in the line too */
    parts: { text: string; ok: boolean }[]
    /** the kana of the line, true where they were heard */
    caught: boolean[]
    /** share of the line's kana that were heard, 0..1 */
    same: number
  }

const ROWS = ['あかさたなはまやらわがざだばぱぁゃゎ', 'いきしちにひみりぎじぢびぴぃ', 'うくすつぬふむゆるぐずづぶぷぅゅゔ', 'えけせてねへめれげぜでべぺぇ', 'おこそとのほもよろをごぞどぼぽぉょ']
const vowelOf = (kana: string) => ROWS.findIndex((r) => r.includes(kana.at(-1)!))

/** Spellings of the same sound made equal: ヲ and オ, ぢ and じ, トウ and トー. */
export function sounds(kana: string[]): string[] {
  const out = kana.map((k) => k.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace('を', 'お').replace('ぢ', 'じ').replace('づ', 'ず'))
  return out.map((k, i) => {
    let j = i - 1
    while (j >= 0 && out[j] === 'ー') j--
    const before = j < 0 ? -1 : vowelOf(out[j])
    const long = before >= 0 && (k === 'あいうえお'[before] || (k === 'う' && before === 4) || (k === 'い' && before === 3))
    return long ? 'ー' : k
  })
}

/** What a and b have in common, in the same order. */
function common(a: string[], b: string[]): [inA: boolean[], inB: boolean[]] {
  const w = b.length + 1
  const best = new Uint16Array((a.length + 1) * w)
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1])
  const inA = a.map(() => false)
  const inB = b.map(() => false)
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { inA[i] = inB[j] = true; i++; j++ } else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++
    else j++
  }
  return [inA, inB]
}

/** Other readings of the words Whisper wrote with kanji, by how they are written. */
export type Readings = Map<string, string[][]>
export async function otherReadings(line: LineText, search: (word: string) => Promise<DictWord[]>): Promise<Readings> {
  const out: Readings = new Map()
  for (const t of line.tokens) {
    if (!t.moraCount || out.has(t.surface) || !/\p{Script=Han}/u.test(t.surface)) continue
    const own = sounds(line.morae.slice(t.moraStart, t.moraStart + t.moraCount).map((m) => m.kana)).join('')
    const words = (await search(t.surface)).filter((w) => w.word === t.surface || w.also?.includes(t.surface))
    out.set(t.surface, words.map((w) => w.morae).filter((m) => sounds(m).join('') !== own))
  }
  return out
}
/** The same text with one word read another way. */
function readAs(line: LineText, at: number, kana: string[]): LineText {
  const { moraStart, moraCount } = line.tokens[at]
  const more = kana.length - moraCount
  return {
    ...line,
    tokens: line.tokens.map((t, i) => (i === at ? { ...t, moraCount: kana.length } : i > at ? { ...t, moraStart: t.moraStart + more } : t)),
    morae: [...line.morae.slice(0, moraStart), ...kana.map((k) => ({ kana: k, tokenIndex: at })), ...line.morae.slice(moraStart + moraCount)],
  }
}

/** Compares by sound, since Whisper picks its own kanji: 橋 for 箸 is no mistake of the speaker's. */
export function compareHeard(line: LineText, text: string, heard: LineText | null, readings?: Readings): Heard {
  // 端 is はし as well as はじ, and Whisper's text doesn't say which one it heard: the one that fits counts.
  if (heard && readings) {
    const fit = (l: LineText) => common(sounds(line.morae.map((m) => m.kana)), sounds(l.morae.map((m) => m.kana)))[0].filter(Boolean).length
    let best = fit(heard)
    for (let i = 0; i < heard.tokens.length; i++) {
      for (const kana of readings.get(heard.tokens[i].surface) ?? []) {
        const other = readAs(heard, i, kana)
        const n = fit(other)
        if (n > best) { best = n; heard = other }
      }
    }
  }
  const want = sounds(line.morae.map((m) => m.kana))
  const got = sounds(heard?.morae.map((m) => m.kana) ?? [])
  const [caught, hit] = common(want, got)
  const parts = (heard?.tokens ?? []).map((t) => {
    const mine = hit.slice(t.moraStart, t.moraStart + t.moraCount)
    return { text: t.surface, ok: !mine.length || mine.every(Boolean) }
  })
  return { state: 'done', text, parts, caught, same: want.length ? hit.filter(Boolean).length / want.length : 0 }
}

/** Below this the take is probably about other words. */
export const OTHER_WORDS = 0.5
