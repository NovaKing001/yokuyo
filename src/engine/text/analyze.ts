import type { LineText, Mora, Reading, TextToken } from '@shared/types'
import { accentPhrases, type AccentDict, type Word } from './accent'
import { CLOSES_CRY, isCry, OPENS_CRY } from './cries'
import type { TextTools } from './dict'
import { furigana } from './furigana'
import { isKana, latinToKana, splitMorae, toHira } from './kana'
import { KANJI, otherWords, withAccents, type Option } from './readings'
import { fullWidthDigits, isNumberText, kanjiNumber, numberToKana, parseNumber, withCounter } from './numbers'

interface Piece {
  surface: string; pos: string; sub1: string; sub2: string; ctype: string; cform: string; lemma: string
  /** hiragana, '' when there is nothing to say */
  reading: string
  /** as pronounced, long vowels in their usual spelling; keeps katakana for katakana words */
  said: string
  accent?: number
  kind?: TextToken['kind']
  /** where it starts in the text */
  at: number
  /** other ways to read it, only when they were asked for */
  options?: Option[]
  /** its reading was chosen by ear or by hand, and no rule may change it */
  chosen?: boolean
}
/** Words that only go with others: こと, さん, the られる of 見られる. */
const GRAMMAR = /^(非自立|接尾|特殊)$/
const kindOf = (pos: string, sub1: string): Piece['kind'] =>
  /^(助詞|助動詞|接頭詞|フィラー|その他)$/.test(pos) || (GRAMMAR.test(sub1) && pos !== '記号') ? 'grammar' : sub1 === '固有名詞' ? 'name' : sub1 === '数' ? 'number' : undefined
const SPEAKABLE = /[\p{L}\p{N}]/u
/** Words IPADIC reads in an unusual way for everyday speech. */
const READINGS: Record<string, string> = { 日本: 'にほん', 一人: 'ひとり', 二人: 'ふたり', 一日: 'いちにち', 今日: 'きょう', 昨日: 'きのう', 明日: 'あした', 大人: 'おとな', 今年: 'ことし', 一昨日: 'おととい', 上手: 'じょうず', 下手: 'へた', 今朝: 'けさ', 七夕: 'たなばた', 他人: 'たにん', 何人: 'なんにん', 何時: 'なんじ', 何日: 'なんにち', 何年: 'なんねん', 何月: 'なんがつ', 何回: 'なんかい', 何度: 'なんど', 何分: 'なんぷん', 何本: 'なんぼん', 何個: 'なんこ', 何歳: 'なんさい', 一番: 'いちばん', 一緒: 'いっしょ', 一度: 'いちど', 一回: 'いっかい', 端: 'はし', 私たち: 'わたしたち', 私達: 'わたしたち', 行き先: 'いきさき', 世論: 'よろん', 現世: 'げんせ', 依頼人: 'いらいにん', 国中: 'くにじゅう' }

function said(surface: string, reading: string, pron: string | undefined, pos: string): string {
  const base = isKana(surface) && surface.length === reading.length ? surface : reading
  const p = toHira(pron ?? '')
  if (pos === '助詞' && surface === 'を') return 'お'
  if (/^(言う|いう|ゆう)$/.test(surface) && reading === 'いう') return 'ゆう'
  if (p.length !== reading.length) return base
  // Only the readings that surprise a learner change: は→わ, へ→え, を→お, という→とゆう
  return [...base].map((c, i) => { const h = toHira(c); return (h === 'は' && p[i] === 'わ') || (h === 'へ' && p[i] === 'え') || (h === 'を' && p[i] === 'お') || (h === 'い' && p[i] === 'ゆ') ? p[i] : c }).join('')
}

/** What to do about words with several readings: use these, and list the others. */
interface Ask { chosen?: Reading[]; options?: boolean }

function pieces(text: string, { tokenizer, accents }: TextTools, { chosen, options }: Ask): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const chunk of text.split(/(\s+)/)) {
    if (!chunk) continue
    if (/^\s+$/.test(chunk)) { out.push({ surface: chunk, pos: '記号', sub1: '空白', sub2: '*', ctype: '*', cform: '*', lemma: chunk, reading: '', said: '', at }); at += chunk.length; continue }
    const start = at
    const others = options || chosen?.some((c) => c.at >= start && c.at < start + chunk.length) ? otherWords(chunk, tokenizer) : undefined
    for (let t of tokenizer.tokenize(chunk)) {
      const s = t.surface_form
      const pick = chosen?.find((c) => c.at === at && c.text === s)
      const known = others?.get(at - start)
      const word = pick && known?.find((o) => o.kana === pick.kana)?.token
      if (word) t = word
      let reading = '', pron = t.pronunciation, pos = t.pos, sub1 = t.pos_detail_1
      if (SPEAKABLE.test(s) || /^ー+$/.test(s)) {
        if (pick) { reading = pick.kana; if (!word) pron = undefined }
        else if (/^日本/.test(s) && /^ニッポン/.test(t.reading ?? '')) { reading = toHira(t.reading!).replace(/^にっぽん/, 'にほん'); pron = undefined }
        else if (READINGS[s] && pos === '名詞') { reading = READINGS[s]; pron = undefined }
        else if (t.reading && t.reading !== '*' && isKana(t.reading)) reading = toHira(t.reading)
        else if (isKana(s)) reading = toHira(s)
        else if (isNumberText(s)) { reading = numberToKana(s); sub1 = '数' }
        else if (/[A-Za-zＡ-Ｚａ-ｚ]/.test(s)) reading = toHira(latinToKana(s))
      } else { pos = '記号'; sub1 = '一般' }
      const latin = /^[A-Za-zＡ-Ｚａ-ｚ]+$/.test(s)
      out.push({ surface: s, pos, sub1, sub2: t.pos_detail_2, ctype: t.conjugated_type, cform: t.conjugated_form, lemma: t.basic_form === '*' ? s : t.basic_form, reading, said: latin ? latinToKana(s) : reading && said(s, reading, pron, pos), kind: kindOf(pos, sub1), at, ...(options && KANJI.test(s) && reading ? { options: withAccents(known ?? [], s, accents) } : {}), ...(pick ? { chosen: true } : {}) })
      at += s.length
    }
  }
  return out
}

/** 何 is なん before t, d, n sounds and counters, なに otherwise. */
function fixNani(ps: Piece[]) {
  ps.forEach((p, i) => {
    if (p.surface !== '何' || p.pos !== '名詞' || p.chosen) return
    const nx = ps[i + 1]
    const nan = nx && (nx.sub1 === '接尾' || nx.sub1 === '数' || /^(で|だ|です|でし|でしょ|だろ|だっ|の|と|という|て|って|なん|なの|なら)/.test(nx.surface))
    p.reading = p.said = nan ? 'なん' : 'なに'
  })
}

/** だれですか is about who, not about だれる, "to become dull", which だれ is only the stem of. */
function fixDare(ps: Piece[]) {
  ps.forEach((p, i) => {
    if (p.surface !== 'だれ' || p.lemma !== 'だれる' || /^(て|た|ない|なかっ|ず|ぬ|ま[すせし]|そう|始|出|きっ|気味)/.test(ps[i + 1]?.surface ?? '')) return
    Object.assign(p, { pos: '名詞', sub1: '代名詞', sub2: '一般', ctype: '*', cform: '*', lemma: 'だれ' })
  })
}

/** Pieces of common grammar that IPADIC takes for a rare word, or cuts in the wrong place: くればいいんだ is no 売淫. `after`: what stands before them.
 *  Every new piece is copied from a sentence in which it is cut well. Found by cutting 5,000 made-up sentences. */
const CUTS: { cut: string[]; after?: RegExp; before?: RegExp; into: [surface: string, like: string][] }[] = [
  { cut: ['ばいいん'], after: /./, into: [['ば', '行けばいいんだ'], ['いい', '行けばいいんだ'], ['ん', '行けばいいんだ']] },
  { cut: ['いたん'], after: /[てで]$/, before: /^(だ|です|でしょ|じゃ|で)/, into: [['い', 'していた'], ['た', 'していた'], ['ん', '行けばいいんだ']] },
  { cut: ['くるん'], after: /[てで]$/, before: /^(だ|です|でしょ|じゃ|で)/, into: [['くる', '連れてくる'], ['ん', '行けばいいんだ']] },
  { cut: ['すると', 'ころ'], into: [['する', '勉強する'], ['ところ', '行くところだ']] },
  { cut: ['すると', 'か'], after: /./, into: [['する', '勉強する'], ['とか', '行くとか']] },
  { cut: ['すると'], after: /./, into: [['する', '勉強する'], ['と', '食べると']] },
  { cut: ['たわけ'], after: /[っいし]$/, into: [['た', '行った'], ['わけ', '行くわけだ']] },
  { cut: ['た', 'いし'], after: /./, into: [['たい', '行きたい'], ['し', '行くし']] },
  { cut: ['て', 'ろ'], after: /./, into: [['てろ', '黙ってろ']] },
  { cut: ['で', 'ろ'], after: /[んい]$/, into: [['でろ', '死んでろよ']] },
  { cut: ['恋し'], before: /^[てた]/, into: [['恋', '恋をする'], ['し', 'している']] },
  // している as people say it in the west of Japan, and no 湿る
  { cut: ['しとる'], into: [['し', 'している'], ['とる', '行っとる']] },
  { cut: ['し', 'とる'], into: [['し', 'している'], ['とる', '行っとる']] },
  { cut: ['しとっ'], into: [['し', 'している'], ['とっ', '行っとった']] },
  { cut: ['しとら'], before: /^[んへ]/, into: [['し', 'している'], ['とら', '行っとらん']] },
  { cut: ['しとり'], before: /^ま/, into: [['し', 'している'], ['とり', '行っとります']] },
  { cut: ['しとん'], into: [['し', 'している'], ['とん', '行っとんの']] },
  { cut: ['ついてる'], after: /^[がにはも]$/, into: [['つい', '電気がついた'], ['てる', '見てる']] },
  { cut: ['ついて'], after: /^[がにはも]$/, before: /^(た|たら|ない|なかっ)$/, into: [['つい', '電気がついた'], ['て', '見てた']] },
  { cut: ['もんじゃ'], before: /^(ない|ねえ|ねぇ|なかっ|なく)/, into: [['もん', '行くもんだ'], ['じゃ', '行くんじゃない']] },
]
function fixCuts(ps: Piece[], { tokenizer }: TextTools): Piece[] {
  const out: Piece[] = []
  const word = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]$/u
  for (let i = 0; i < ps.length;) {
    const last = out.at(-1)
    const rule = CUTS.find(({ cut, after, before }) => cut.every((c, k) => ps[i + k]?.surface === c && !ps[i + k].chosen)
      && (!after || (!!last && word.test(last.surface) && after.test(last.surface))) && (!before || before.test(ps[i + cut.length]?.surface ?? '')))
    let at = ps[i].at
    const made: Piece[] = []
    for (const [s, like] of rule?.into ?? []) {
      const t = tokenizer.tokenize(like).find((x) => x.surface_form === s)
      if (!t) break
      const reading = toHira(t.reading ?? s)
      made.push({ surface: s, pos: t.pos, sub1: t.pos_detail_1, sub2: t.pos_detail_2, ctype: t.conjugated_type, cform: t.conjugated_form, lemma: t.basic_form === '*' ? s : t.basic_form, reading, said: said(s, reading, t.pronunciation, t.pos), kind: kindOf(t.pos, t.pos_detail_1), at })
      at += s.length
    }
    if (rule && made.length === rule.into.length) { out.push(...made); i += rule.cut.length } else out.push(ps[i++])
  }
  return out
}

/** Puts cries together again, and gives a word that is cut off with っ back to itself: はいっ is はい, not 入る. Only for words that stand alone between two signs. */
function fixCries(ps: Piece[], tools: TextTools): Piece[] {
  const out: Piece[] = []
  for (let i = 0; i < ps.length;) {
    let j = i
    while (j < ps.length && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+$/u.test(ps[j].surface)) j++
    if (j === i) { out.push(ps[i++]); continue }
    const run = ps.slice(i, j)
    const closed = j === ps.length || CLOSES_CRY.test(ps[j].surface)
    i = j
    const surface = run.map((p) => p.surface).join('')
    if (!closed || run.some((p) => p.chosen)) { out.push(...run); continue }
    const [first] = run
    if ((!out.length || OPENS_CRY.test(out[out.length - 1].surface)) && isCry(surface)) {
      const reading = toHira(surface)
      out.push({ surface, pos: '感動詞', sub1: '*', sub2: '*', ctype: '*', cform: '*', lemma: surface, reading, said: surface, kind: 'cry', at: first.at })
      continue
    }
    const last = run[run.length - 1]
    const bare = surface.replace(/[っッ]+$/, '')
    if (bare === surface || !bare || (run.length === 1 && !inflecting(last.pos))) { out.push(...run); continue }
    const again = pieces(bare, tools, {}).map((p) => ({ ...p, at: p.at + first.at }))
    const end = again[again.length - 1]
    const cut = surface.slice(bare.length)
    if (end.reading) { end.surface += cut; end.reading += toHira(cut); end.said += cut }
    out.push(...(end.reading ? again : run))
  }
  return out
}

/** Joins digits with their counter, and neighbours that the accent dictionary lists as one word. */
function joinWords(ps: Piece[], dict: AccentDict, { chosen, options }: Ask): Piece[] {
  const picked = (at: number, surface: string) => chosen?.find((c) => c.at === at && c.text === surface)
  const others = (surface: string, more: Option[] = []) => (options ? { options: withAccents(more, surface, dict) } : {})
  const out: Piece[] = []
  for (let i = 0; i < ps.length;) {
    const p = ps[i]
    if (p.sub1 === '数' && isNumberText(p.surface)) {
      let j = i + 1
      const digits = (x?: Piece) => !!x && x.sub1 === '数' && isNumberText(x.surface)
      while (digits(ps[j]) || (/^[.,．，]$/.test(ps[j]?.surface ?? '') && /^[0-9０-９]/.test(ps[j - 1].surface) && /^[0-9０-９]/.test(ps[j + 1]?.surface ?? ''))) j++
      const num = ps.slice(i, j).map((x) => x.surface).join(''), v = parseNumber(num)
      const c = ps[j], hasCounter = c && c.pos === '名詞' && (c.sub1 === '接尾' || /^[月日年時分]$/.test(c.surface)) && c.reading
      if (v !== null || j > i + 1) {
        const surface = num + (hasCounter ? c.surface : '')
        const pick = picked(p.at, surface)
        const reading = pick?.kana ?? READINGS[surface] ?? (hasCounter ? withCounter(c.surface === '組' && /年$/.test(out.at(-1)?.surface ?? '') ? String(parseNumber(num)) : num, c.surface, c.reading) : numberToKana(num))
        const alt = [surface, fullWidthDigits(num) + (hasCounter ? c.surface : ''), kanjiNumber(v ?? 0) + (hasCounter ? c.surface : '')]
        const accent = alt.flatMap((s) => dict.entries(s)).find((e) => e.kana === reading)?.accent
        // 一人 and 十分 are words of their own; 三十七人 is only a number.
        const word = hasCounter && !/^[0-9０-９]/.test(num) && dict.entries(surface).some((e) => e.kana === reading)
        out.push({ ...p, surface, lemma: surface, reading, said: reading, sub1: '一般', accent, kind: word ? undefined : 'number', ...others(surface, sevens(reading)) })
        i = hasCounter ? j + 1 : j
        continue
      }
    }
    let joined = false
    if (!p.chosen && /^(名詞|接頭詞)$/.test(p.pos) && !/^(代名詞|非自立|接尾|特殊)$/.test(p.sub1) && p.reading) {
      for (let j = Math.min(ps.length, i + 5); j > i + 1; j--) {
        const run = ps.slice(i, j), last = run[run.length - 1]
        if (!run.every((x) => !x.chosen && (x.reading || x.surface === '々') && (/^(名詞|接頭詞)$/.test(x.pos) || x.surface === '々') && !/^(代名詞|非自立|特殊)$/.test(x.sub1)) || !(last.pos === '名詞' || last.surface === '々')) continue
        const surface = run.map((x) => x.surface).join(''), reading = run.map((x) => x.reading).join('')
        const found = dict.entries(surface), want = READINGS[surface] ?? reading
        // Sound changes at the join (にほん+ひと, て+かみ) make the dictionary reading the better one.
        const pick = picked(p.at, surface)
        const hit = pick ? { kana: pick.kana, accent: found.find((e) => e.kana === pick.kana)?.accent } : found.find((e) => e.kana === want) ?? (found.length === 1 && (last.surface === '々' || similar(found[0].kana, want)) ? found[0] : undefined)
        if (!hit) continue
        const kana = isKana(surface) ? surface : hit.kana
        out.push({ ...last, at: p.at, ...(KANJI.test(surface) ? others(surface) : {}), pos: '名詞', surface, lemma: surface, reading: hit.kana, said: kana, sub1: last.sub1 === '接尾' ? '一般' : last.sub1, accent: hit.accent, kind: last.sub1 === '固有名詞' ? 'name' : undefined })
        i = j; joined = true
        break
      }
    }
    if (!joined) { out.push(p); i++ }
  }
  return out
}
/** 七 is なな as well as しち next to most counters. */
const sevens = (reading: string): Option[] => [['なな', 'しち'], ['しち', 'なな']].filter(([a]) => reading.includes(a)).map(([a, b]) => ({ kana: reading.replace(a, b), cost: 1500 }))
function similar(a: string, b: string): boolean {
  let k = 0
  while (k < a.length && a[k] === b[k]) k++
  let t = 0
  while (t < a.length - k && t < b.length - k && a[a.length - 1 - t] === b[b.length - 1 - t]) t++
  return Math.max(a.length, b.length) - k - t <= 2 && k + t >= Math.max(a.length, b.length) / 2
}

function lemmaAccent(p: Piece, dict: AccentDict): number | undefined {
  if (p.accent !== undefined || !p.reading) return p.accent
  const inflects = p.pos === '動詞' || p.pos === '形容詞'
  if (!inflects) return FIXED[`${p.surface}:${p.pos}`] ?? dict.lookup(p.surface, p.reading) ?? (p.surface !== p.lemma ? dict.lookup(p.lemma, p.reading) : undefined)
  const l = p.lemma
  if (l in VERBS) return VERBS[l]
  const all = dict.entries(l)
  if (!all.length) return isKana(l) ? dict.lookup(l, toHira(l)) : undefined
  // 行く lists いく and ゆく: take the reading that shares the most kana with what was read here
  let best = all[0], score = -1
  for (const e of all) { let k = 0; while (k < p.reading.length && e.kana[k] === p.reading[k]) k++; if (k > score) { score = k; best = e } }
  return score > 0 ? best.accent : undefined
}
const VERBS: Record<string, number> = { する: 0, 来る: 1, くる: 1, いる: 0, 居る: 0, ある: 1, なる: 1, 成る: 1, できる: 2, 出来る: 2, いく: 0, 行く: 0, おく: 0, しまう: 0, くれる: 0, もらう: 0, あげる: 0, みる: 1, くださる: 3, いう: 0, 言う: 0, 思う: 2, いい: 1, よい: 1, 良い: 1, ない: 1, 無い: 1, ほしい: 2, 欲しい: 2, おる: 1, やる: 0, わかる: 2, 分かる: 2 }
const FIXED: Record<string, number> = { 'この:連体詞': 0, 'その:連体詞': 0, 'あの:連体詞': 0, 'どの:連体詞': 1, 'もの:名詞': 2, 'こと:名詞': 2, '事:名詞': 2, 'ため:名詞': 2, 'はず:名詞': 0, 'つもり:名詞': 0, 'ほう:名詞': 1, '方:名詞': 1, 'わけ:名詞': 1, 'まま:名詞': 0, 'これ:名詞': 0, 'それ:名詞': 0, 'あれ:名詞': 0, 'どれ:名詞': 1, 'ここ:名詞': 0, 'そこ:名詞': 0, 'あそこ:名詞': 0, 'どこ:名詞': 1, 'だれ:名詞': 1, '誰:名詞': 1, 'いつ:名詞': 1, '何:名詞': 1, '私:名詞': 0, 'もう:副詞': 1, 'そう:副詞': 0 }
/** For the dictionary page: the accent that was set by hand for this word, if any. */
export const accentByHand = (word: string): number | undefined => BY_HAND.get(word)
const BY_HAND = new Map([...Object.entries(VERBS), ...Object.entries(FIXED).map(([k, a]): [string, number] => [k.split(':')[0], a])])
/** Verbs and adjectives, which stand in the dictionary under another form. */
export const inflecting = (pos?: string): boolean => pos === '動詞' || pos === '形容詞'

/** chosen: readings that go before those of the dictionary */
export function analyzeLine(text: string, tools: TextTools, chosen?: Reading[]): LineText { return analyze(text, tools, { chosen }).line }

/** The same, with the ways in which each word could be read as well; the first is always the one in use. */
export function analyze(text: string, tools: TextTools, ask: Ask): { line: LineText; options: Option[][]; starts: number[] } {
  const raw = fixCries(fixCuts(pieces(text, tools, ask), tools), tools)
  fixNani(raw)
  fixDare(raw)
  // (笑) is a stage direction, not a word
  raw.forEach((p, i) => { if (/^[笑泣汗拍手]+$/.test(p.surface) && /[(（【]$/.test(raw[i - 1]?.surface ?? '') && /^[)）】]/.test(raw[i + 1]?.surface ?? '')) p.reading = p.said = '' })
  const ps = joinWords(raw, tools.accents, ask)
  for (const p of ps) p.accent = lemmaAccent(p, tools.accents)
  const tokens: TextToken[] = [], morae: Mora[] = [], words: Word[] = []
  ps.forEach((p, i) => {
    const m = splitMorae(p.said)
    words.push({ surface: p.surface, pos: p.pos, sub1: p.sub1, sub2: p.sub2, ctype: p.ctype, cform: p.cform, lemma: p.lemma, morae: m.map(toHira), accent: p.accent, adverbAccent: p.pos === '形容詞' && p.surface !== p.lemma ? tools.accents.entries(p.surface).find((e) => e.kana === p.reading)?.accent : undefined })
    const content = /^(名詞|動詞|形容詞|副詞|連体詞|接続詞|感動詞)$/.test(p.pos)
    tokens.push({ surface: p.surface, reading: p.reading, furigana: furigana(p.surface, p.reading), pos: p.pos, ...(p.lemma !== p.surface ? { dictionaryForm: p.lemma } : {}), ...(content && p.accent !== undefined ? { accent: p.accent } : {}), ...(p.kind && m.length ? { kind: p.kind } : {}), moraStart: morae.length, moraCount: m.length })
    for (const kana of m) morae.push({ kana, tokenIndex: i })
  })
  for (const ph of accentPhrases(words)) {
    if (ph.accent === undefined) continue
    const at = tokens[ph.from].moraStart, T = ph.accent
    for (let k = 1; k <= ph.morae; k++) {
      const m = morae[at + k - 1]
      m.high = T === 1 ? k === 1 : k > 1 && (T === 0 || k <= T)
      if (k === T) m.dropAfter = true
    }
  }
  const options = ps.map((p) => (p.options && p.reading ? [{ kana: p.reading, cost: 0 }, ...p.options.filter((o) => o.kana !== p.reading)] : []))
  return { line: { text, tokens, morae }, options, starts: ps.map((p) => p.at) }
}
