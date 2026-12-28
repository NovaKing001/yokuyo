/** The pitch accent dictionary as something to look words up in: by kanji, kana, romaji or English. */
import type { DictWord, WordEntry, WordQuery } from '@shared/types'
import { accentByHand, inflecting } from './analyze'
import { EXTRA } from './extra-words'
import { isKana, romajiToKana, splitMorae, toHira } from './kana'

/** Words that JMdict doesn't count as common come after all of those that it does. */
const RARE = 20
const COMMON = 10

interface Row extends DictWord { /** hiragana, for comparing */ hira: string; order: number }

const isLatin = (s: string) => /^[\p{Script=Latin}\p{M}\s'’.,()-]+$/u.test(s)
/** The four patterns, as src/renderer/src/lib/patterns.ts names them. */
const fits = (w: DictWord, pattern: WordQuery['pattern']) => {
  const [a] = w.accents
  return !pattern || (pattern === 'heiban' ? a === 0 : pattern === 'atamadaka' ? a === 1 : pattern === 'odaka' ? a > 1 && a === w.morae.length : a > 1 && a < w.morae.length)
}
/** Always the same order, but not the one of the file, so that browsing doesn't show 愛, 愛する, 愛情. */
const mixed = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 1_000_003; return (h * 7919) % 1_000_003 }

export class WordIndex {
  private readonly rows: Row[] = []
  private readonly byKana = new Map<string, Row[]>()
  private readonly byWord = new Map<string, Row[]>()

  /** accents: the lines of accents.txt; meanings: those of meanings.txt. See scripts/build-*.mjs */
  constructor(accents: string, meanings: string) {
    const about = new Map<string, { rank: number; kind: DictWord['kind']; meaning: string }>()
    for (const line of meanings.split('\n')) {
      const [w, k, rank, kind, meaning] = line.split('\t')
      if (meaning) about.set(`${w}\t${toHira(k || w)}`, { rank: rank === 'x' ? RARE : Number(rank), kind: kind as DictWord['kind'], meaning })
    }
    // The same word in another spelling is one entry: 押し入れ, 押入れ, 押入
    const same = new Map<string, Row>()
    for (const line of [...EXTRA, ...accents.split('\n')]) {
      const [word, k, pos] = line.split('\t')
      if (!pos) continue
      const kana = k || word, hira = toHira(kana), known = about.get(`${word}\t${hira}`)
      if (this.byWord.get(word)?.some((r) => r.hira === hira)) continue
      let list = pos.split(',').map(Number)
      // The marks above the lines use a few accents that were set by hand, and both must say the same.
      const hand = accentByHand(word)
      if (hand !== undefined && !this.byWord.has(word)) list = [hand, ...list.filter((a) => a !== hand)]
      const key = `${hira}\t${list}\t${known?.meaning}`
      const twin = known && same.get(key)
      if (twin) {
        // the commoner spelling gives the entry its name
        if (known.rank < twin.order) { twin.also = [twin.word, ...(twin.also ?? [])]; twin.word = word; twin.order = known.rank; if (known.rank < RARE) twin.common = true } else if (word !== twin.word) twin.also = [...(twin.also ?? []), word]
        this.put(this.byWord, word, twin)
        continue
      }
      const row: Row = { word, kana, morae: splitMorae(kana), accents: list, hira, order: known?.rank ?? RARE + 1, ...(known ? { meaning: known.meaning, kind: known.kind, ...(known.rank < RARE ? { common: true } : {}) } : {}) }
      same.set(key, row)
      this.rows.push(row)
      this.put(this.byWord, word, row)
      this.put(this.byKana, hira, row)
    }
  }
  private put(map: Map<string, Row[]>, key: string, row: Row) { const l = map.get(key); if (l) l.push(row); else map.set(key, [row]) }

  search({ text, pattern, limit = 60 }: WordQuery): DictWord[] {
    const q = text.normalize('NFKC').trim().toLowerCase()
    const wanted = this.rows.filter((r) => fits(r, pattern))
    if (!q) return wanted.filter((r) => r.order < COMMON).map((r) => ({ r, at: r.order * 1_000_003 + mixed(r.word) })).sort((a, b) => a.at - b.at).slice(0, limit).map(({ r }) => plain(r))
    const found: { r: Row; how: number }[] = []
    const add = (test: (r: Row) => number) => { for (const r of wanted) { const how = test(r); if (how >= 0) found.push({ r, how }) } }
    if (isLatin(q)) {
      const kana = romajiToKana(q)
      const english = q.replace(/^(to|a|an|the)\s+/, '').replace(/[^\p{L}\p{N}\s'-]/gu, '').trim()
      const whole = english ? new RegExp(`(^|[^a-z])${english.replace(/[-]/g, '\\-')}($|[^a-z])`) : null
      add((r) => {
        const read = kana ? this.kanaMatch(r, kana) : -1
        const text = r.meaning?.toLowerCase()
        const plainText = text?.replace(/\((?:[^()]|\([^()]*\))*\)/g, '').trim() ?? ''
        const first = plainText.split(/[;,]/)[0].replace(/^(to|a|an|the)\s+/, '').trim()
        const meant = !whole || !text ? -1 : first === english ? (r.common ? 0 : 1) : plainText.split(/[;,]/).some((g) => g.trim().replace(/^(to|a|an|the)\s+/, '') === english) ? 2 : english.length > 2 && whole.test(plainText) ? 5 : -1
        return read < 0 ? meant : meant < 0 ? read : Math.min(read, meant)
      })
    } else if (isKana(q)) {
      const kana = toHira(q)
      add((r) => this.kanaMatch(r, kana))
    } else {
      add((r) => {
        const how = [r.word, ...(r.also ?? [])].map((w) => (w === q ? 0 : w.startsWith(q) ? 3 : w.includes(q) ? 6 : 99))
        return Math.min(...how) === 99 ? -1 : Math.min(...how)
      })
    }
    return found.sort((a, b) => a.how - b.how || a.r.order - b.r.order || a.r.morae.length - b.r.morae.length || (a.r.hira < b.r.hira ? -1 : a.r.hira > b.r.hira ? 1 : 0)).slice(0, limit).map(({ r }) => plain(r))
  }
  private kanaMatch(r: Row, kana: string): number { return r.hira === kana ? 0 : r.hira.startsWith(kana) ? 4 : -1 }

  /** The entry of a word in a sentence; `lemma` is its dictionary form when it is inflected. */
  entry({ surface, lemma, reading, pos }: { surface: string; lemma?: string; reading?: string; pos?: string }): WordEntry | null {
    const word = lemma ?? surface
    const kana = toHira(reading ?? '')
    const inflects = inflecting(pos)
    const shared = (r: Row) => { let n = 0; while (n < kana.length && r.hira[n] === kana[n]) n++; return n }
    const best = (list: Row[]) => [...list].sort((a, b) => (kana ? shared(b) - shared(a) || a.hira.length - b.hira.length : 0) || a.order - b.order)[0]
    const written = this.byWord.get(word)
    // 行く is both いく and ゆく: the reading decides. Without one it is the commonest.
    let row = written && best(kana && !inflects ? written.filter((r) => r.hira === kana) : written)
    let sure = true
    if (!row) {
      // Written in kana here, but with kanji in the dictionary: きれい is 綺麗.
      const all = (this.byKana.get(isKana(word) ? toHira(word) : inflects ? '' : kana) ?? []).filter((r) => !pos || !r.kind || (inflects ? r.kind === (pos === '動詞' ? 'v' : 'a') : r.kind !== 'v' && r.kind !== 'a'))
      const hand = accentByHand(word)
      const right = hand === undefined ? all : all.filter((r) => r.accents[0] === hand)
      row = [...(right.length ? right : all)].sort((a, b) => a.order - b.order)[0]
      sure = (hand !== undefined && right.length > 0) || new Set(all.filter((r) => r.common).map((r) => r.accents[0])).size <= 1
    }
    if (!row) return null
    const others = (this.byKana.get(row.hira) ?? []).filter((r) => r !== row).sort((a, b) => a.order - b.order)
    return { word: plain(row), others: others.slice(0, 12).map(plain), sure }
  }
}
const plain = ({ hira: _, order: __, ...w }: Row): DictWord => w
