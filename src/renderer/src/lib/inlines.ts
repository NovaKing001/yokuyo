import type { DictWord, LineText, VoiceSentence, WordAnswer, WordTryResult } from '@shared/types'
import { beginning, heardFall, judgeAccent, judgeInSentence, LONGEST, SHORTEST, showsAccent } from '@engine/core/accent'
import { toHira } from '@engine/text/kana'
import { wordPatterns } from './patterns'

// ───────── where a word stands in a line ─────────
export interface WordPlace {
  /** its tokens, endings included: 食べた is two */
  from: number
  to: number
  /** its first kana, and how many are its own */
  mora: number
  own: number
  /** its own kana, and the first one of a particle or です behind it */
  kana: string[]
  /** where the marks over the line let it fall, 0 = nowhere */
  drop: number
}

/** Null when the marks don't say how the word at this token goes, or when it is only a part of a longer one. */
export function placeAt(text: LineText, token: number): WordPlace | null {
  const word = wordPatterns(text).find((w) => w.from === token)
  if (!word) return null
  const { from, to } = word
  // 雨水 has one melody, and it isn't that of 雨. The endings of a verb belong to it.
  if (to > from && text.tokens[from].pos === '名詞') return null
  const mora = text.tokens[from].moraStart
  const own = text.tokens[to].moraStart + text.tokens[to].moraCount - mora
  const next = text.tokens[to + 1]
  // What follows is still carried by the word's melody, for a kana at least: に of について, で of です.
  const n = own + (next?.moraCount && /^(助詞|助動詞)$/.test(next.pos) ? 1 : 0)
  const drop = text.morae.slice(mora, mora + own).findIndex((m) => m.dropAfter) + 1
  return { from, to, mora, own, kana: text.morae.slice(mora, mora + n).map((m) => m.kana), drop }
}

/** How many kana from the first on are judged: with the particle when both fit. 0 when that can't be done. */
export function judged(own: number, all: number): number {
  const n = all <= LONGEST ? all : own
  return n >= SHORTEST && n <= LONGEST ? n : 0
}

/** What to look for in the lines before they are taken apart. An inflected word keeps its beginning. */
export function needles(w: DictWord): string[] {
  const all = [w.word, ...(w.also ?? []), w.kana, toHira(w.kana)]
  const stem = (s: string) => (/[^ぁ-ゖ]/.test(s) ? s.replace(/[ぁ-ゖ]+$/, '') : s.length > 2 ? s.slice(0, -1) : s)
  return [...new Set(w.kind === 'v' || w.kind === 'a' ? all.map(stem) : all)].filter(Boolean)
}

// ───────── sentences for the synthetic voice ─────────
/** Sentences that any word fits into. */
export function frames(w: DictWord): { text: string; at: number; meaning: string }[] {
  const it = w.meaning ? `“${w.meaning.split(/[;,(]/)[0].trim()}”` : 'it'
  const frame = (before: string, after: string, meaning: string) => ({ text: before + w.word + after, at: before.length, meaning })
  const learned = frame('', 'という言葉を覚えました。', `I learned the word for ${it}.`)
  return w.kind === 'n'
    ? [frame('', 'について話しました。', `We talked about ${it}.`), frame('次は', 'です。', `Next is ${it}.`), learned]
    : [learned, frame('', 'と書いてください。', `Please write ${it}.`), frame('次の言葉は', 'です。', `The next word is ${it}.`)]
}

/** The accents a sentence has to be said with so that the word in it falls where the dictionary lets it. Null when the voice runs it together with something else. `mora`: its first kana in the sentence */
export function withWordAccent({ phrases }: VoiceSentence, mora: number, own: number, accent: number): number[] | null {
  const out = phrases.map((p) => p.accent)
  let first = 0
  for (const [i, p] of phrases.entries()) {
    const at = mora - first
    const n = p.morae.length
    if (at >= 0 && at < n) {
      // A phrase falls once: after an earlier fall the word has none of its own.
      if (at + own > n || (p.accent <= at && p.accent < n)) return null
      if (accent) out[i] = at + accent
      else if (p.accent <= at + own) out[i] = n
      return out
    }
    first += n
  }
  return null
}

// ───────── the answer ─────────
/** `heights` and `original`: four for each of `all` kana, of which `own` are the word's. `known`: the synthetic voice said the original as it was told */
export function answerFor(where: 'alone' | 'particle' | 'sentence', heights: number[], original: number[], accent: number, own: number, all: number, known = false): { answer: WordAnswer; heard?: number } {
  const n = judged(own, all)
  if (!n || original.length !== heights.length) return { answer: 'none' }
  const fall = heardFall(accent, n), a = beginning(heights, n), b = beginning(original, n)
  if (where === 'sentence' && !known && !showsAccent(b, fall)) return { answer: 'none' }
  const v = where === 'sentence' ? judgeInSentence(a, b, fall, known) : judgeAccent(a, b, fall)
  return v.verdict === 'wrong' ? { answer: 'wrong', heard: v.heard } : { answer: v.verdict }
}

/** The first clear answer counts, as in the lessons. That it came later all the same is kept beside it. */
export function settle(tries: { answer: WordAnswer; heard?: number }[]): Pick<WordTryResult, 'answer' | 'heard' | 'later'> | null {
  if (!tries.length) return null
  const at = tries.findIndex((t) => t.answer === 'right' || t.answer === 'wrong')
  const first = tries[at] ?? tries[tries.length - 1]
  return { ...first, ...(first.answer === 'wrong' && tries.slice(at).some((t) => t.answer === 'right') ? { later: true as const } : {}) }
}

/** held: right everywhere, sentences included; clear: right wherever it could be judged; few: too little was clear */
export type Held = 'held' | 'clear' | 'mixed' | 'never' | 'few'
export function heldUp(results: Pick<WordTryResult, 'where' | 'answer'>[]): { held: Held; right: number; clear: number; all: number } {
  const right = results.filter((r) => r.answer === 'right').length
  const clear = right + results.filter((r) => r.answer === 'wrong').length
  const all = results.length
  const sentence = results.some((r) => r.where === 'sentence' && r.answer === 'right')
  const held: Held = clear < 2 ? 'few' : right < clear ? (right ? 'mixed' : 'never') : clear === all && sentence ? 'held' : 'clear'
  return { held, right, clear, all }
}
export function heldText(results: Pick<WordTryResult, 'where' | 'answer'>[]): string {
  const { held, right, clear, all } = heldUp(results)
  if (held === 'held') return `The accent held: right in ${all === 2 ? 'both' : `all ${all}`} places.`
  if (held === 'mixed') return `The accent did not hold: right in ${right} of the ${clear} places that were clear.`
  if (held === 'never') return `The accent was different in ${clear === 2 ? 'both' : `all ${clear}`} places that were clear.`
  if (held === 'few') return 'Too little was clear to say whether the accent held.'
  return clear < all ? `Right in the ${clear} places that were clear. ${all - clear === 1 ? 'One was' : `${all - clear} were`} not, so it is still open whether the accent held.`
    : `Right in both places. A sentence is still missing to say whether the accent held.`
}
