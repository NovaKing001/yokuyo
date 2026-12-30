/** Which words stand at one character of a text: what the pop-up dictionary shows. */
import type { LineText, ScanWord, TextToken } from '@shared/types'
import { inflecting } from './analyze'
import { isVerbEnding } from './endings'
import type { WordIndex } from './lookup'

/** the longest phrase that is looked up as one, in tokens */
const LONGEST = 7
/** phrases that may only be in an added dictionary; there are at most 54 of them around a word */
const MOST = 40
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+$/u
const KANJI = /[\p{Script=Han}々]/u

/** て and ば belong to the verb before them, and so do た, ない, ます and られる. */
const ending = (t?: TextToken, before?: TextToken): boolean => !!t && (t.pos === '助動詞' || (inflecting(before?.pos) && isVerbEnding(t, before)) || (t.pos === '助詞' && /^(て|で|ば|ちゃ|じゃ|ながら|たり|だり)$/.test(t.surface)))

export function scanLine(line: LineText, at: number, index: WordIndex): ScanWord[] {
  const { tokens } = line
  const starts: number[] = []
  let sum = 0
  for (const t of tokens) { starts.push(sum); sum += t.surface.length }
  let i = tokens.findIndex((t, k) => at >= starts[k] && at < starts[k] + t.surface.length)
  if (i < 0 || !tokens[i].reading && !JAPANESE.test(tokens[i].surface)) return []
  const end = (k: number): number => starts[k] + tokens[k].surface.length
  // Pointing at an ending means the word it belongs to: at た in 食べた, 食べる.
  if (ending(tokens[i], tokens[i - 1])) {
    let k = i
    while (k > 0 && ending(tokens[k], tokens[k - 1])) k--
    if (inflecting(tokens[k].pos)) i = k
  }
  const withEndings = (k: number): number => {
    if (!inflecting(tokens[k].pos)) return end(k)
    let j = k
    while (ending(tokens[j + 1], tokens[j])) j++
    return end(j)
  }
  const out: ScanWord[] = []
  const seen = new Set<string>()
  const add = (w: ScanWord): void => {
    const key = w.entry ? `${w.entry.word.word}|${w.entry.word.kana}` : w.word
    if (seen.has(key)) return
    seen.add(key)
    out.push(w)
  }

  // 1. phrases of several words around it, the longest first: 気がする, 日本語能力試験
  const runs: [from: number, to: number][] = []
  for (let a = Math.max(0, i - LONGEST + 1); a <= i; a++) for (let b = Math.max(i, a + 1); b < Math.min(tokens.length, a + LONGEST); b++) runs.push([a, b])
  runs.sort(([a, b], [c, d]) => d - c - (b - a) || Math.abs(a - i) - Math.abs(c - i))
  for (const [a, b] of runs) {
    const run = tokens.slice(a, b + 1)
    if (!run.every((t) => JAPANESE.test(t.surface))) continue
    if (run[0].pos === '助詞' || run[0].pos === '助動詞') continue
    const head = run.slice(0, -1)
    const last = run[run.length - 1]
    const before = head.map((t) => t.surface).join('')
    for (const [word, reading, to] of [
      [before + last.surface, run.map((t) => t.reading).join(''), end(b)],
      ...(last.dictionaryForm ? [[before + last.dictionaryForm, '', withEndings(b)]] : []),
    ] as [string, string, number][]) {
      // Short runs of kana look like words by chance: はい in 日本にはいる
      if (!KANJI.test(word) && word.length < 4) continue
      const entry = index.exact(word, reading)
      if (entry || (KANJI.test(word) && out.length < MOST)) add({ from: starts[a], to, word, reading, entry })
    }
  }

  // 2. the word itself
  const t = tokens[i]
  const word = t.dictionaryForm ?? t.surface
  const particle = t.pos === '助詞' || t.pos === '助動詞'
  // が the particle is not 蛾
  // A cry only has an entry under just this spelling: う is not 卯.
  const cry = t.kind === 'cry'
  const own = particle || cry ? index.exact(word, t.reading) : index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos || undefined })
  add({ from: starts[i], to: withEndings(i), word, reading: t.dictionaryForm ? '' : t.reading, entry: own, ...(particle ? {} : { whole: true }), ...(cry ? { cry } : {}) })

  // 3. smaller words and the single kanji under the pointer: 能力 and 力 in 日本語能力試験
  const inside = Math.min(Math.max(at, starts[i]), end(i) - 1) - starts[i]
  if (KANJI.test(t.surface[inside] ?? '') && t.surface.length > 1) {
    const parts: [number, number][] = []
    for (let a = 0; a <= inside; a++) for (let b = inside + 1; b <= t.surface.length; b++) if (b - a < t.surface.length) parts.push([a, b])
    parts.sort(([a, b], [c, d]) => d - c - (b - a) || Math.abs(a - inside) - Math.abs(c - inside))
    for (const [a, b] of parts) {
      const part = t.surface.slice(a, b)
      if (![...part].every((c) => KANJI.test(c))) continue
      const entry = index.exact(part, '')
      if (entry || b - a === 1) add({ from: starts[i] + a, to: starts[i] + b, word: part, reading: '', entry })
    }
  }
  return out
}
