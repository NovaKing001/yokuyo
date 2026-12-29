/** Words that can be read in more than one way: 方 is ほう and かた. What the dictionary knows about them, by their place in a text. */
import type { KuromojiToken, ViterbiNode } from 'kuromoji/src/Tokenizer.js'
import Tokenizer from 'kuromoji/src/Tokenizer.js'
import type { AccentDict } from './accent'
import { toHira } from './kana'

/** Another way to read a word. */
export interface Option {
  /** hiragana */
  kana: string
  /** how much less likely than the usual reading in this sentence, in the units of the dictionary; about 700 are a factor of e */
  cost: number
  /** the word it is then: 行った is a form of 行く, or of 行う */
  token?: KuromojiToken
}

export const KANJI = /[\p{Script=Han}々〆ヶ]/u
/** What a reading costs that only the accent dictionary has: さくじつ for 昨日. It has many old ones too, so they only count
 *  for words that would otherwise have a single reading, except for these. */
const ACCENTS_ONLY = 6000
const EVERYDAY: Record<string, [kana: string, cost: number][]> = { 私: [['あたし', 4500]], 明日: [['みょうにち', 5000]], 良い: [['いい', 1500]], 皆: [['みんな', 1500]] }

/** For each word that tokenize() finds in a text without spaces: the other words with the same spelling, by where it starts. */
export function otherWords(text: string, tokenizer: Tokenizer): Map<number, Option[]> {
  const out = new Map<number, Option[]>()
  let before = 0
  for (const sentence of Tokenizer.splitByPunctuation(text)) {
    if (KANJI.test(sentence)) {
      const lattice = tokenizer.getLattice(sentence)
      const path = tokenizer.viterbi_searcher.search(lattice)
      const join = (a: ViterbiNode | undefined, b: ViterbiNode | undefined) => tokenizer.viterbi_searcher.connection_costs.get(a?.right_id ?? 0, b?.left_id ?? 0)
      path.forEach((used, i) => {
        const at = used.start_pos - 1
        if (used.type !== 'KNOWN' || !KANJI.test(sentence.slice(at, at + used.length))) return
        const total = (n: ViterbiNode) => join(path[i - 1], n) + n.cost + join(n, path[i + 1])
        const own = total(used)
        const best = new Map<string, Option>()
        for (const n of lattice.nodes_end_at[at + used.length] ?? []) {
          if (n.start_pos !== used.start_pos || n.type !== 'KNOWN') continue
          const token = tokenizer.formatter.formatEntry(n.name, n.start_pos, n.type, tokenizer.token_info_dictionary.getFeatures(String(n.name)).split(','))
          if (!token.reading || token.reading === '*') continue
          const kana = toHira(token.reading)
          const cost = total(n) - own
          if (cost < (best.get(kana)?.cost ?? Infinity)) best.set(kana, { kana, cost, token })
        }
        out.set(before + at, [...best.values()])
      })
    }
    before += sentence.length
  }
  return out
}

/** Adds what only the accent dictionary knows. */
export function withAccents(options: Option[], surface: string, accents: AccentDict): Option[] {
  const everyday = EVERYDAY[surface]
  const known = options.map((o) => ({ ...o, cost: Math.min(o.cost, everyday?.find(([k]) => k === o.kana)?.[1] ?? Infinity) }))
  const more = everyday?.map(([kana, cost]) => ({ kana, cost })) ?? (options.length < 2 ? accents.entries(surface).map((e) => ({ kana: e.kana, cost: ACCENTS_ONLY })) : [])
  return [...known, ...more.filter((m, i) => !options.some((o) => o.kana === m.kana) && more.findIndex((x) => x.kana === m.kana) === i)]
}
