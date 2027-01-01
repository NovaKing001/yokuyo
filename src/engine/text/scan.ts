/** Which words stand at one character of a text: what the pop-up dictionary shows. */
import type { LineText, ScanWord, TextToken, WordEntry } from '@shared/types'
import { inflecting } from './analyze'
import { usualParent } from '@shared/parents'
import { isTeNai, isVerbEnding } from './endings'
import { formNames } from './forms'
import { onlyWord, wordHeads } from './heads'
import type { WordIndex } from './lookup'
import { counterOf } from './numbers'
import { othersOf } from './others'

/** the longest phrase that is looked up as one, in tokens */
const LONGEST = 7
/** phrases that may only be in an added dictionary; there are at most 54 of them around a word */
const MOST = 40
/** A word and its particle, far more often than the word a dictionary writes the same way: こんにちは, ほんの, ものの, ときに (by the way), あの and ねえや. */
const TWO_WORDS = new Set(['今日は', '本の', '物の', '時に', '彼の', '姉や'])
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+$/u
const KANJI = /[\p{Script=Han}々]/u

const POTENTIAL = [...'えけげせてねべめれ'].map((e, i): [string, string] => [e, 'うくぐすつぬぶむる'[i]])

/** て and ば belong to the verb before them, and so do た, ない, ます, られる and the てる of 見てる. */
const ending = (t?: TextToken, before?: TextToken): boolean => !!t && (t.pos === '助動詞' || isTeNai(t, before) || (inflecting(before?.pos) && isVerbEnding(t, before)) || (t.pos === '助詞' && /^(て|で|ば|ちゃ|じゃ|ながら|たり|だり)$/.test(t.surface)))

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
  const lastOf = (k: number): number => {
    let j = k
    if (inflecting(tokens[k].pos)) while (ending(tokens[j + 1], tokens[j])) j++
    return j
  }
  const withEndings = (k: number): number => end(lastOf(k))
  const out: ScanWord[] = []
  const seen = new Set<string>()
  const add = (w: ScanWord): void => {
    const key = w.entry ? `${w.entry.word.word}|${w.entry.word.kana}` : w.word
    if (seen.has(key)) return
    seen.add(key)
    out.push(w)
  }

  /** The word that stands there, and the one it is a form of. */
  const made = new Map<number, { found: ScanWord[]; own: WordEntry | null; names: string[] }>()
  const wordAt = (k: number): { found: ScanWord[]; own: WordEntry | null; names: string[] } => {
    const had = made.get(k)
    if (had) return had
    const t = tokens[k]
    const word = t.dictionaryForm ?? t.surface
    const particle = t.pos === '助詞' || t.pos === '助動詞'
    // が the particle is not 蛾
    // A cry only has an entry under just this spelling: う is not 卯.
    const cry = t.kind === 'cry'
    // The ない of じゃない and the ある of である are looked up like the words they come from.
    const own = particle && /^(ない|ある)$/.test(word) ? index.entry({ surface: word, lemma: word, pos: word === 'ない' ? '形容詞' : '動詞' }) : particle || cry ? index.exact(word, t.reading) : index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos || undefined })
    const names = particle || cry ? [] : formNames(tokens, k, lastOf(k))
    // 10時 is no word to learn, but 時 is. The number itself only opens where an added dictionary has it.
    const counter = own || t.kind !== 'number' ? undefined : counterOf(word)
    if (counter) {
      const all = { found: [{ from: starts[k], to: end(k), word: counter, reading: '', entry: index.counter(counter, t.reading), whole: true }, { from: starts[k], to: end(k), word, reading: t.reading, entry: null }] as ScanWord[], own: null, names }
      made.set(k, all)
      return all
    }
    const found: ScanWord[] = [{ from: starts[k], to: withEndings(k), word, reading: t.dictionaryForm ? '' : t.reading, entry: own, ...(particle ? {} : { whole: true }), ...(cry ? { cry } : {}), ...(names.length ? { forms: names } : {}) }]
    // 駆け回れる is only a form of 駆け回る. Which of the two is shown first depends on what the dictionaries have.
    // Of rarer verbs, such as 申し送れる, no dictionary has the form, but it has the verb.
    const plain = !own && t.pos === '動詞' && KANJI.test(word) ? POTENTIAL.map(([e, u]) => (word.endsWith(e + 'る') ? word.slice(0, -2) + u : '')).find(Boolean) : undefined
    const base = usualParent(word) ?? (plain && index.exact(plain, '')?.word.kind === 'v' ? plain : undefined)
    if (base) found.push({ from: starts[k], to: withEndings(k), word: base, reading: '', entry: index.entry({ surface: base, lemma: base, reading: t.reading, pos: t.pos }), whole: true, of: word, forms: ['potential', ...names] })
    const all = { found, own, names }
    made.set(k, all)
    return all
  }
  // What a phrase is about: 自分で is 自分 with a particle. An expression goes by the word pointed at, or else by the one before that.
  const heads = wordHeads(line)
  const about = (a: number, b: number): NonNullable<ScanWord['about']> => {
    const one = onlyWord(heads, a, b)
    let k = one ?? heads[i]
    if (one === undefined && k < a) { k = i; while (k >= a && heads[k] !== k) k--; if (k < a) k = heads.findIndex((h, n) => n >= a && n <= b && h === n) }
    return { words: k < 0 ? [] : wordAt(k).found, only: one !== undefined }
  }

  // 降って is 降る, and not the 下って that a dictionary also writes this way. What only looks like such a phrase comes after the word.
  const later: ScanWord[] = []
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
    for (const [word, reading, to, can] of [
      [before + last.surface, run.map((t) => t.reading).join(''), end(b)],
      ...(last.dictionaryForm ? [[before + last.dictionaryForm, '', withEndings(b)]] : []),
      // 引き起こせる, which is cut in two, is 引き起こす
      ...(usualParent(last.dictionaryForm ?? last.surface) ? [[before + usualParent(last.dictionaryForm ?? last.surface)!, '', withEndings(b), 'potential']] : []),
    ] as [string, string, number, string?][]) {
      // Short runs of kana look like words by chance: はい in 日本にはいる
      if (!KANJI.test(word) && word.length < 4) continue
      const entry = index.exact(word, reading)
      const forms = to === end(b) && !can && word === before + last.surface ? [] : [...(can ? [can] : []), ...formNames(tokens, b, lastOf(b))]
      const onlyForm = (inflecting(tokens[a].pos) && lastOf(a) >= b) || TWO_WORDS.has(word)
      if (entry || (KANJI.test(word) && out.length < MOST)) (onlyForm ? (w: ScanWord) => void later.push(w) : add)({ from: starts[a], to, word, reading, entry, ...(forms.length ? { forms } : {}), ...(can ? { of: before + (last.dictionaryForm ?? last.surface) } : {}), about: about(a, b) })
    }
  }

  // 2. the word itself
  const t = tokens[i]
  const word = t.dictionaryForm ?? t.surface
  const particle = t.pos === '助詞' || t.pos === '助動詞'
  const { found, own, names } = wordAt(i)
  found.forEach(add)

  later.forEach(add)
  // 証す for the noun 証し, and the parts of 逃げ去る
  for (const o of othersOf(t, tokens[i + 1])) {
    const entry = index.exact(o.word, '')
    if (entry?.word.kind !== o.kind || !entry.word.meaning || (o.guess && !entry.word.common)) continue
    const forms = o.kind === 'v' && o.endings ? names : []
    add({ from: starts[i] + o.from, to: o.endings ? withEndings(i) : starts[i] + o.to, word: o.word, reading: '', entry, ...(forms.length ? { forms } : {}) })
  }
  if (own && !particle && KANJI.test(word)) for (const entry of index.homographs(own, word).slice(0, 2)) add({ from: starts[i], to: withEndings(i), word, reading: entry.word.kana, entry, ...(names.length ? { forms: names } : {}) })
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
