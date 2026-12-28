import type { LineText, TextToken } from '@shared/types'

/** The four pitch patterns of Tokyo Japanese, named by where the pitch falls. */
export type PatternId = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka'
export const PATTERNS: { id: PatternId; kanji: string; kana: string; about: string; /** said with が, which tells heiban and odaka apart */ example: { word: string; kana: string[]; accent: number; meaning: string } }[] = [
  { id: 'heiban', kanji: '平板', kana: 'へいばん', about: 'Rises and never falls, not even on the particle.', example: { word: '桜', kana: ['さ', 'く', 'ら', 'が'], accent: 0, meaning: 'cherry blossom' } },
  { id: 'atamadaka', kanji: '頭高', kana: 'あたまだか', about: 'Falls right after the first kana.', example: { word: '緑', kana: ['み', 'ど', 'り', 'が'], accent: 1, meaning: 'green' } },
  { id: 'nakadaka', kanji: '中高', kana: 'なかだか', about: 'Falls somewhere inside the word.', example: { word: '卵', kana: ['た', 'ま', 'ご', 'が'], accent: 2, meaning: 'egg' } },
  { id: 'odaka', kanji: '尾高', kana: 'おだか', about: 'Falls after the last kana, so you only hear it on the particle.', example: { word: '男', kana: ['お', 'と', 'こ', 'が'], accent: 3, meaning: 'man' } },
]
export const patternInfo = (id: PatternId) => PATTERNS.find((p) => p.id === id)!

/** accent: 0 = never falls, n = falls after kana n; length: of the word without its particle */
export function patternOf(accent: number, length: number): PatternId {
  return accent === 0 ? 'heiban' : accent === 1 ? 'atamadaka' : accent < length ? 'nakadaka' : 'odaka'
}

export interface WordPattern { /** tokens, both included, without the particles */ from: number; to: number; pattern: PatternId }

const isAux = (t: TextToken) => t.pos === '助動詞' && !/^(です|だ)$/.test(t.dictionaryForm ?? t.surface)
const inflects = (t: TextToken) => t.pos === '動詞' || t.pos === '形容詞'

/**
 * The pattern of each word, read from the marks that are drawn over it. So the name always fits what is on screen,
 * whether the marks come from the dictionary or from the synthetic voice.
 */
export function wordPatterns({ tokens, morae }: LineText): WordPattern[] {
  const high = (i: number) => !!morae[i]?.high
  /** a rise from low to high, or a high start after something low */
  const begins = (i: number) => (high(i) ? !high(i - 1) : high(i + 1))
  const words: { from: number; to: number }[] = []
  let open: { from: number; to: number } | null = null
  tokens.forEach((t, i) => {
    if (!t.moraCount) { open = null; return }
    const last = open && tokens[open.to]
    const before = tokens[i - 1]
    if (open && last && open.to === i - 1) {
      const joins = isAux(t)
        // 田中さん, 勉強する, 食べ始める: one word as long as the pitch doesn't start over
        || (!begins(t.moraStart) && ((/^(名詞|接頭詞)$/.test(last.pos) && /^(名詞|動詞)$/.test(t.pos)) || (inflects(last) && inflects(t))))
      if (joins) { open.to = i; return }
    }
    // 食べている
    if (open && last && open.to === i - 2 && t.pos === '動詞' && /^(て|で)$/.test(before.surface) && inflects(last) && !begins(t.moraStart)) { open.to = i; return }
    if (/^(助詞|助動詞|記号)$/.test(t.pos)) return
    open = { from: i, to: i }
    words.push(open)
  })
  return words.flatMap(({ from, to }, k): WordPattern[] => {
    const a = tokens[from].moraStart
    const end = tokens[to].moraStart + tokens[to].moraCount
    const length = end - a
    if (morae.slice(a, end).some((m) => m.high === undefined)) return []
    const fall = morae.slice(a, end).findIndex((m) => m.dropAfter) + 1
    if (fall) {
      // 行くから: the fall belongs to から, verbs have no odaka
      const pattern = fall === length && fall > 1 && tokens.slice(from, to + 1).some((t) => inflects(t)) ? 'heiban' : patternOf(fall, length)
      return [{ from, to, pattern }]
    }
    // all low: it leans on the word before it
    if (!morae.slice(a, end + 1).some((m) => m.high)) return []
    // At the end of a phrase the voice makes no difference between heiban and odaka, but the dictionary does.
    const alone = !tokens[to + 1]?.moraCount || words[k + 1]?.from === to + 1
    const accent = from === to && !inflects(tokens[from]) ? tokens[from].accent : undefined
    return [{ from, to, pattern: alone && accent === length ? patternOf(accent, length) : 'heiban' }]
  })
}

/** The pattern for each mora; particles take that of the word they follow. */
export function moraPatterns(line: LineText, words = wordPatterns(line)): (PatternId | undefined)[] {
  const out = new Array<PatternId | undefined>(line.morae.length).fill(undefined)
  words.forEach((w, k) => {
    for (let i = w.from; i < (words[k + 1]?.from ?? line.tokens.length); i++) {
      const t = line.tokens[i]
      if (!t.moraCount || (i > w.to && !/^(助詞|助動詞)$/.test(t.pos))) break
      out.fill(w.pattern, t.moraStart, t.moraStart + t.moraCount)
    }
  })
  return out
}
