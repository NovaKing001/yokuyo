import type { CueWord } from '@shared/types'
import type { RawCue } from './parse'
import { cleanCueText } from './clean'

const GAP = 0.7
const MIN = 1.5
const MAX = 7

/** How long a word probably takes to say; automatic captions give only its start. */
function sayTime(text: string): number {
  const kana = (text.match(/[ぁ-ゖァ-ヺー]/g) ?? []).length
  const kanji = (text.match(/[一-龯々]/g) ?? []).length
  const other = (text.match(/[A-Za-z0-9]/g) ?? []).length
  return Math.max(0.25, kana * 0.15 + kanji * 0.28 + other * 0.08) * 1.25
}

const SENTENCE_END = /(?:[。．！？!?…]|です|ます|でした|ました|ません|ですね|ますね|ですよ|だよ|だね|かな|よね|ください)$/
const CLAUSE_END = /(?:、|,|けど|から|ので|のに|って|たら|れば|ても|とか|が|は|て|で|に|を|も)$/

/** Cuts too long a run where a speaker would breathe: big gaps, ends of sentences, then clauses. */
function cut(words: CueWord[]): CueWord[][] {
  const start = words[0].start
  const end = words.at(-1)!.end
  if (end - start <= MAX || words.length < 2) return [words]
  let best = -1
  let bestScore = -Infinity
  let joined = ''
  for (let i = 1; i < words.length; i++) {
    joined += words[i - 1].text
    const left = words[i - 1].end - start
    const right = end - words[i].start
    if (left < MIN || right < MIN) continue
    const tail = joined.trimEnd()
    const score =
      Math.max(0, words[i].start - words[i - 1].end) * 6 +
      (SENTENCE_END.test(tail) ? 2 : CLAUSE_END.test(tail) ? 0.8 : 0) -
      (left > MAX ? (left - MAX) * 0.5 : 0) -
      Math.abs(left - right) / (end - start)
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  if (best < 0) best = Math.ceil(words.length / 2)
  return [...cut(words.slice(0, best)), ...cut(words.slice(best))]
}

/** Turns speech-recognition words into lines a person can say in one breath. */
export function phrasesFromWords(cues: RawCue[]): RawCue[] {
  const words: CueWord[] = []
  for (const c of cues) {
    for (const w of c.words ?? [{ text: c.text.replace(/\n/g, ' '), start: c.start, end: c.end }]) {
      if (/^\s*(?:[[［(（].*[\])）］]|[♪♫♬]+)\s*$/.test(w.text) || !cleanCueText(w.text)) {
        // [音楽] and the like are pauses; punctuation belongs to the word before it
        if (/^[\s。、！？!?,.…]+$/.test(w.text) && words.length) words.at(-1)!.text += w.text.trim()
        continue
      }
      words.push({ ...w, text: w.text.replace(/^\s*(?:>{2,}|≫)\s*/, ' ') })
    }
  }
  words.sort((a, b) => a.start - b.start)
  words.forEach((w, i) => {
    const next = words[i + 1]?.start ?? Infinity
    w.end = Math.min(next, w.start + sayTime(w.text), Math.max(w.end, w.start + 0.15))
    if (next - w.end < 0.25) w.end = next
  })

  let runs: CueWord[][] = []
  for (const w of words) {
    const run = runs.at(-1)
    const before = run?.at(-1)
    if (!run || !before || w.start - before.end > GAP) {
      runs.push([w])
      continue
    }
    const said = before.end - run[0].start
    if (/[。！？!?]$/.test(before.text.trimEnd()) && said >= MIN) runs.push([w])
    else run.push(w)
  }
  runs = runs.flatMap(cut)

  // a stray word joins its neighbour when the pause between them is short
  for (let i = 0; i < runs.length; i++) {
    const len = (r: CueWord[]): number => r.at(-1)!.end - r[0].start
    if (len(runs[i]) >= 0.8) continue
    const prev = runs[i - 1]
    const next = runs[i + 1]
    const gapPrev = prev ? runs[i][0].start - prev.at(-1)!.end : Infinity
    const gapNext = next ? next[0].start - runs[i].at(-1)!.end : Infinity
    if (Math.min(gapPrev, gapNext) > 1) continue
    if (gapPrev <= gapNext && prev && len(prev) + len(runs[i]) + gapPrev <= MAX) {
      prev.push(...runs[i])
      runs.splice(i--, 1)
    } else if (next && gapNext <= 1 && len(next) + len(runs[i]) + gapNext <= MAX) {
      next.unshift(...runs[i])
      runs.splice(i--, 1)
    }
  }
  return runs.map((run) => {
    const line = run.map((w, i) => ({ ...w, text: i ? w.text : w.text.trimStart() }))
    return { start: run[0].start, end: run.at(-1)!.end + 0.1, text: line.map((w) => w.text).join('').trim(), words: line }
  })
}
