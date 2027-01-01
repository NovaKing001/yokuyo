/** The pitch accent dictionary as something to look words up in: by kanji, kana, romaji or English. */
import type { DictWord, WordEntry, WordQuery } from '@shared/types'
import { accentByHand, inflecting } from './analyze'
import { EXTRA } from './extra-words'
import { isSuffix, meantBy, OBVIOUS } from './kana-words'
import { OWN_WORDS } from './own-words'
import { counterOf, numberSpellings } from './numbers'
import { isKana, romajiToKana, splitMorae, toHira } from './kana'

/** Words that JMdict doesn't count as common come after all of those that it does. */
const RARE = 20
const COMMON = 10

const KANJI = /[\p{Script=Han}々]/u
/** さんぼん and いっぽん for ほん, さんがい for かい */
const HARD = 'はひふへほかきくけこさしすせそ', SOFT = 'ばびぶべぼがぎぐげござじずぜぞ', P = 'ぱぴぷぺぽ'
const voicedKana = (kana: string): string[] => { const at = HARD.indexOf(kana[0]); return at < 0 ? [] : [SOFT[at], P[at]].filter(Boolean).map((k) => k + kana.slice(1)) }

/** There are 124,000 of these, so nothing is kept that can be worked out: `plain` adds the morae. */
interface Row extends Omit<DictWord, 'morae'> { /** hiragana, for comparing */ hira: string; order: number; /** how many morae */ long: number }
/** Nearly always one, and then without an array around it. */
type Rows = Row | Row[]

const isLatin = (s: string) => /^[\p{Script=Latin}\p{M}\s'’.,()-]+$/u.test(s)
/** The four patterns, as src/renderer/src/lib/patterns.ts names them. */
const fits = (w: Row, pattern: WordQuery['pattern']) => {
  const [a] = w.accents
  return !pattern || (pattern === 'heiban' ? a === 0 : pattern === 'atamadaka' ? a === 1 : pattern === 'odaka' ? a > 1 && a === w.long : a > 1 && a < w.long)
}
/** Always the same order, but not the one of the file, so that browsing doesn't show 愛, 愛する, 愛情. */
const mixed = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 1_000_003; return (h * 7919) % 1_000_003 }

export class WordIndex {
  private readonly rows: Row[] = []
  private readonly byKana = new Map<string, Rows>()
  private readonly byWord = new Map<string, Rows>()

  /** accents: the lines of accents.txt; meanings: those of meanings.txt. See scripts/build-*.mjs */
  constructor(accents: string, meanings: string) {
    const about = new Map<string, { rank: number; kind: DictWord['kind']; meaning: string }>()
    for (const line of meanings.split('\n')) {
      const [w, k, rank, kind, meaning] = line.split('\t')
      if (meaning) about.set(`${w}\t${toHira(k || w)}`, { rank: rank === 'x' ? RARE : Number(rank), kind: kind as DictWord['kind'], meaning })
    }
    // いい is only listed as よい, so without this the commonest of all adjectives has no meaning.
    const good = about.get('良い\tよい')
    if (good) about.set('良い\tいい', good)
    for (const { word, kana, kind, meaning } of OWN_WORDS) about.set(`${word}\t${toHira(kana)}`, { rank: kana === word ? 0 : 9, kind, meaning })
    // The same word in another spelling is one entry: 押し入れ, 押入れ, 押入
    const same = new Map<string, Row>()
    for (const line of [...EXTRA, ...OWN_WORDS.map((w) => `${w.word}\t${w.kana === w.word ? '' : w.kana}\t${w.accent}`), ...accents.split('\n')]) {
      const [word, k, pos] = line.split('\t')
      if (!pos) continue
      const kana = k || word, hira = toHira(kana), known = about.get(`${word}\t${hira}`)
      if (this.get(this.byWord, word)?.some((r) => r.hira === hira)) continue
      let list = pos === '-' ? [] : pos.split(',').map(Number)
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
      const row: Row = { word, kana, long: splitMorae(kana).length, accents: list, hira, order: known?.rank ?? RARE + 1, ...(known ? { meaning: known.meaning, kind: known.kind, ...(known.rank < RARE ? { common: true } : {}) } : {}) }
      same.set(key, row)
      this.rows.push(row)
      this.put(this.byWord, word, row)
      this.put(this.byKana, hira, row)
    }
  }
  private put(map: Map<string, Rows>, key: string, row: Row) { const l = map.get(key); if (Array.isArray(l)) l.push(row); else map.set(key, l ? [l, row] : row) }
  private get(map: Map<string, Rows>, key: string): Row[] | undefined { const l = map.get(key); return !l || Array.isArray(l) ? l : [l] }

  search({ text, pattern, limit = 60 }: WordQuery): DictWord[] {
    const q = text.normalize('NFKC').trim().toLowerCase()
    const wanted = this.rows.filter((r) => fits(r, pattern))
    if (!q) return wanted.filter((r) => r.order < COMMON && r.accents.length).map((r) => ({ r, at: r.order * 1_000_003 + mixed(r.word) })).sort((a, b) => a.at - b.at).slice(0, limit).map(({ r }) => plain(r))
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
    return found.sort((a, b) => a.how - b.how || a.r.order - b.r.order || a.r.long - b.r.long || (a.r.hira < b.r.hira ? -1 : a.r.hira > b.r.hira ? 1 : 0)).slice(0, limit).map(({ r }) => plain(r))
  }
  private kanaMatch(r: Row, kana: string): number { return r.hira === kana ? 0 : r.hira.startsWith(kana) ? 4 : -1 }

  /** What a word in hiragana usually is, for the ones where the ranks alone would say something else. */
  private meant(kana: string, inflects: boolean): { row: Row; sure: boolean } | undefined {
    const usual = meantBy(kana)
    const row = usual && this.get(this.byWord, usual.word)?.find((r) => r.hira === kana)
    if (!usual || !row || (inflects && row.kind !== 'v' && row.kind !== 'a')) return undefined
    // The marks above the line say it with the accent that was set by hand.
    const hand = accentByHand(kana)
    return { row: hand === undefined || row.accents[0] === hand ? row : { ...row, accents: [hand, ...row.accents.filter((a) => a !== hand)] }, sure: usual.sure }
  }
  /** For words written in kanji: the kana that can hardly mean any other word. かばん is 鞄, but あめ is 雨 or 飴. */
  kanaOf(words: string[]): [kana: string, word: string][] {
    const out: [string, string][] = []
    for (const word of words) for (const r of this.get(this.byWord, word) ?? []) {
      if (this.alone(r)) out.push([r.hira, word])
    }
    return out
  }
  /** Whether these kana mean this word unless something in the text says otherwise: いく is 行く, but きる is 切る or 着る. A rare word is more likely another piece of text that sounds like it. */
  private plainly(r: Row): boolean {
    const usual = meantBy(r.hira)
    if (usual) return usual.sure
    if (OBVIOUS.has(r.word)) return true
    const sort = (x: Row) => (x.kind === 'v' || x.kind === 'a' ? x.kind : '')
    return !!r.common && !(this.get(this.byKana, r.hira) ?? []).some((x) => x.word !== r.word && x.common && sort(x) === sort(r) && x.order < r.order + 3)
  }
  /** Whether its kana can hardly mean any other word. */
  private alone(r: Row): boolean {
    const usual = meantBy(r.hira)
    if (usual) return usual.sure && !!this.get(this.byWord, usual.word)?.some((x) => x.word === r.word && x.hira === r.hira)
    const all = this.get(this.byKana, r.hira) ?? []
    const common = all.filter((x) => x.common)
    return all.length === 1 || (common.length === 1 && common[0].word === r.word)
  }
  /** Other words that are written the same but read another way, and mean something else: だく beside いだく for 抱く. */
  homographs(entry: WordEntry, written: string): WordEntry[] {
    const { word } = entry
    if (word.word !== written && !word.also?.includes(written)) return []
    return (this.get(this.byWord, written) ?? []).filter((r) => r.common && r.kana !== word.kana && r.meaning !== word.meaning).sort((a, b) => a.order - b.order)
      .map((r) => ({ word: plain(r), others: [], sure: true }))
  }
  /** Only a word that is written just like this; the reading decides between several. */
  exact(word: string, reading: string): WordEntry | null {
    const written = this.get(this.byWord, word)
    if (!written) return null
    const kana = toHira(reading)
    return this.entry({ surface: word, ...(written.some((r) => r.hira === kana) ? { reading } : {}) })
  }
  /** What is counted, as it is said after a number: the じ of 時 in 10時, and the ほん of 本 in 三本. */
  counter(word: string, said: string): WordEntry | null {
    const row = (this.get(this.byWord, word) ?? []).filter((r) => [r.hira, ...voicedKana(r.hira)].some((k) => toHira(said).endsWith(k))).sort((a, b) => b.hira.length - a.hira.length || a.order - b.order)[0]
    return row ? this.exact(word, row.kana) : null
  }
  /** The entry of a word in a sentence; `lemma` is its dictionary form when it is inflected. */
  entry({ surface, lemma, reading, pos }: { surface: string; lemma?: string; reading?: string; pos?: string }): WordEntry | null {
    const word = lemma ?? surface
    let kana = toHira(reading ?? '')
    const inflects = inflecting(pos)
    // き of 来た is くる, though きたる looks closer.
    if (word === '来る' && !kana.startsWith('きた')) kana = ''
    // はいっ is said with a っ that its entry はい doesn't have.
    if (lemma && !inflects && !/[っッ]$/.test(lemma)) kana = kana.replace(/っ+$/, '')
    const shared = (r: Row) => { let n = 0; while (n < kana.length && r.hira[n] === kana[n]) n++; return n }
    const best = (list: Row[]) => [...list].sort((a, b) => (kana ? shared(b) - shared(a) || a.hira.length - b.hira.length : 0) || a.order - b.order)[0]
    if (isSuffix(surface, pos)) return null
    const meant = this.meant(word, inflects)
    const spelled = [word, ...numberSpellings(word)].find((w) => this.byWord.has(w))
    const written = meant || !spelled ? undefined : this.get(this.byWord, spelled)
    // 行く is both いく and ゆく: the reading decides. Without one it is the commonest.
    let row = written && best(kana && !inflects ? written.filter((r) => r.hira === kana) : written)
    let sure = true
    // 泣きやむ is 泣き止む in the dictionary: the same kanji and the same kana.
    if (!meant && !written && inflects && kana && !isKana(word)) {
      let same = 0
      while (same < surface.length && surface[same] === word[same]) same++
      const whole = kana.slice(0, kana.length - (surface.length - same)) + word.slice(same)
      row = best((this.get(this.byKana, whole) ?? []).filter((r) => [...word].every((c) => !/\p{Script=Han}/u.test(c) || r.word.includes(c)) && r.kind === (pos === '動詞' ? 'v' : 'a')))
    }
    const heard = !written && !row
    if (meant) ({ row, sure } = meant)
    else if (!row) {
      // Written in kana here, but with kanji in the dictionary: きれい is 綺麗.
      // Kanji that no dictionary has are at most another spelling, never a word that only sounds the same: 10時 is not 従事.
      const other = !isKana(word), number = counterOf(word) !== undefined
      const all = (this.get(this.byKana, !other ? toHira(word) : inflects || number ? '' : kana) ?? []).filter((r) => !other || isKana(r.word) || [...word].some((c) => KANJI.test(c) && r.word.includes(c))).filter((r) => !pos || !r.kind || (inflects ? r.kind === (pos === '動詞' ? 'v' : 'a') : r.kind !== 'v' && r.kind !== 'a'))
      const hand = accentByHand(word)
      const right = hand === undefined ? all : all.filter((r) => r.accents[0] === hand)
      row = [...(right.length ? right : all)].sort((a, b) => a.order - b.order)[0]
      sure = (hand !== undefined && right.length > 0) || new Set(all.filter((r) => r.common).map((r) => r.accents[0])).size <= 1
    }
    if (!row) return null
    const others = (this.get(this.byKana, row.hira) ?? []).filter((r) => r !== row && r.word !== row.word).sort((a, b) => a.order - b.order)
    const guess = heard && row.word !== word && !this.plainly(row)
    return { word: plain(row), others: others.slice(0, 12).map(plain), sure, ...(guess ? { guess } : {}) }
  }
}
const plain = ({ hira: _, order: __, long: ___, ...w }: Row): DictWord => ({ ...w, morae: splitMorae(w.kana) })
