/** Which consonant a kana began with, going by the sounds the phone classifier hears around it. */
import type { LineText } from '@shared/types'
import { alignLine } from './align'
import { NCLASS, type PhoneMap } from './phones'
import model from './onset-model.json'

/** Kana whose first sound can be checked, by that sound. */
export type OnsetTarget = keyof typeof model

const asLine = (kana: string[]): LineText => ({
  text: kana.join(''), morae: kana.map((k) => ({ kana: k, tokenIndex: 0 })),
  tokens: [{ surface: kana.join(''), reading: kana.join(''), furigana: [], pos: '名詞', moraStart: 0, moraCount: kana.length }],
})
/**
 * Lays the word out over the recording and describes the consonant of mora `at`: what the moments just before it,
 * its two halves and the start of its vowel sound like, and how long it and its vowel are.
 */
export function onsetFeatures(map: PhoneMap, kana: string[], at: number): number[] | null {
  const segs = alignLine(asLine(kana), map).segments.filter((s) => s.mora === at), on = segs.find((s) => s.onset), vowel = segs.find((s) => !s.onset)
  if (!on || !vowel) return null
  const half = Math.max(on.from + 1, (on.from + on.to) >> 1), out: number[] = []
  const pool = (from: number, to: number) => {
    const a = Math.max(0, Math.min(map.frames - 1, from)), b = Math.max(a + 1, Math.min(map.frames, to))
    for (let k = 0; k < NCLASS; k++) { let v = 0; for (let t = a; t < b; t++) v += Math.log(map.p[t * NCLASS + k] + 1e-3); out.push(v / (b - a) / 3) }
  }
  pool(on.from - 5, on.from); pool(on.from, half); pool(half, on.to); pool(vowel.from, Math.min(vowel.to, vowel.from + 5))
  out.push(Math.log(on.to - on.from), Math.log(vowel.to - vowel.from))
  return out
}

interface Model { classes: string[]; mid: number[]; scale: number; w: number[][]; bias: number[] }
/** `heard`: the sound it was most like; `sure` = false when it could be more than one */
export interface OnsetVerdict { fits: boolean; heard: string; sure: boolean; p: number }
export const SURE_ONSET = 0.75
/**
 * Tells what a consonant sounded like. The weights were fitted on recordings of native speakers only (Common Voice, CC0;
 * FLEURS and Kanji alive, CC BY 4.0), each laid out as if the wanted sound had been said. On words of theirs that were
 * kept out of the fit, a right sound was called right in 3 to 8 of 10 cases and wrong in 1 to 4 of 100, a wrong one was
 * called right in 0 to 5 of 100; the rest is "not clear". Not measured on learners.
 */
export function judgeOnset(x: number[], target: OnsetTarget): OnsetVerdict {
  const { classes, mid, w, scale, bias } = model[target] as Model
  const z = classes.map((_, c) => x.reduce((s, v, i) => s + (v - mid[i]) * w[c][i] * scale, bias[c])), top = Math.max(...z)
  const e = z.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0), best = z.indexOf(top), p = 1 / sum
  return { fits: classes[best] === target && p >= SURE_ONSET, heard: classes[best], sure: p >= SURE_ONSET, p }
}
