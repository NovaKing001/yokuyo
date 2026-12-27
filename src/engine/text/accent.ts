import { splitMorae, toHira } from './kana'

/** Everyday words the kanjium list lacks or lists only under another spelling. */
const EXTRA = `いくら 1,いくつ 1,それとも 3,もう一度:もういちど 0,もう一回:もういっかい 0,ありがとう 2,でも 1,だから 1,しかし 2,そして 0,すみません 4,ごめんなさい 5,おはよう 0,こんばんは 5,
富士山:ふじさん 1,よく 1,お酒:おさけ 0,お店:おみせ 0,お水:おみず 0,お寿司:おすし 2,お皿:おさら 0,お客さん:おきゃくさん 0,お客様:おきゃくさま 4,おいしい 3,かわいい 3,うれしい 3,たのしい 3,すごい 2,ください 3`

/** Pitch accents from the kanjium list: number of the mora after which the pitch drops, 0 = never. */
export class AccentDict {
  private readonly surfaces = new Map<string, string>()
  private readonly readings = new Map<string, number>()
  constructor(tsv: string) {
    const extra = EXTRA.split(/,\s*/).map((e) => { const [w, a] = e.trim().split(' '), [s, k = ''] = w.split(':'); return `${s}\t${k}\t${a}` })
    for (const line of extra.concat(tsv.split('\n'))) {
      const [s, k, p] = line.split('\t')
      if (!p) continue
      const kana = toHira(k || s), pos = parseInt(p), had = this.surfaces.get(s)
      this.surfaces.set(s, had ? `${had};${kana}:${pos}` : `${kana}:${pos}`)
      const r = this.readings.get(kana)
      this.readings.set(kana, r === undefined || r === pos ? pos : -1)
    }
  }
  entries(surface: string): { kana: string; accent: number }[] {
    return (this.surfaces.get(surface) ?? '').split(';').filter(Boolean).map((e) => { const i = e.lastIndexOf(':'); return { kana: e.slice(0, i), accent: Number(e.slice(i + 1)) } })
  }
  /** Exact word and reading, else by reading alone when every word with that reading agrees. */
  lookup(surface: string, reading: string): number | undefined {
    const e = this.entries(surface).find((x) => x.kana === reading)
    if (e) return e.accent
    const r = this.readings.get(reading)
    return r === undefined || r < 0 ? undefined : r
  }
}

/** One word as the accent rules see it. */
export interface Word {
  surface: string
  pos: string; sub1: string; sub2: string
  ctype: string; cform: string
  lemma: string
  /** pronounced morae of this word, hiragana */
  morae: string[]
  /** accent of the dictionary form; undefined = unknown */
  accent?: number
  /** accent of an adverbial form with its own dictionary entry (早く, よく) */
  adverbAccent?: number
}
export interface Phrase { from: number; to: number; morae: number; accent?: number }

const isLongTail = (m: string, prev = '') => /^[んっー]$/.test(m) || (m === 'う' && /[うくすつぬふむゆるぐずづぶぷおこそとのほもよろごぞどぼぽゅょ]$/.test(prev)) || (m === 'い' && /[えけせてねへめれげぜでべぺぇいきしちにひみりぎじびぴ]$/.test(prev)) || (/^[あえお]$/.test(m) && m === { あ: 'あ', え: 'え', お: 'お' }[m] && prev.endsWith(m))

const FLAT_SUFFIX = new Set(['語', '的', '性', '化', '中', '場', '線', '代', '用', '式', '目', '家', '製', '型', '側', '色'])
const PRE_SUFFIX = new Set(['人', '駅', '県', '市', '区', '員', '者', '会', '部', '店', '校', '室', '館', '車', '府', '所', '師', '士', '機'])
const KEEP_SUFFIX = new Set(['さん', 'ちゃん', '君', 'くん', '様', 'さま', '氏', 'さん達'])
/** Where the drop goes when these follow a word without a drop: offset from the end of the word. */
const AFTER_NOUN: Record<string, number | null> = {
  まで: 1, より: 1, など: 1, なんか: 1, くらい: 1, ぐらい: 1, ばかり: 1, さえ: 1, しか: 1, とか: 1, なら: 1, こそ: 1, みたい: 1,
  // null: stays flat
  が: null, を: null, に: null, は: null, も: null, へ: null, で: null, と: null, の: null, や: null, ね: null, よ: null, か: null, って: null, だけ: null, ほど: null, から: null, な: null, さ: null, ずつ: null, ぞ: null, として: null, という: null, わ: null,
}
const AFTER_VERB: Record<string, number | null> = {
  から: 0, ので: 0, のに: 0, けど: 0, けれど: 0, けれども: 0, が: 0, し: 0, か: 0, よ: 0, な: 0, ぞ: 0, ぜ: 0, さ: 0, わ: 0, は: 0, も: 0, ん: 0, の: 0,
  まで: 1, くらい: 1, ぐらい: 1, みたい: 1, らしい: 2, だけ: null, ほど: null, ね: null, に: null, を: null,
}

type Kind = 'noun' | 'verb' | 'adj' | 'aux' | 'particle' | 'other'
const isVerb = (w?: Word) => w?.pos === '動詞'
const isTe = (w?: Word) => !!w && ((w.pos === '助詞' && /^(て|で|ちゃ|じゃ|ても|でも|ては|では|てから)$/.test(w.surface)) || (w.pos === '助動詞' && (w.lemma === 'た' || w.lemma === 'だ') && /^[ただ]/.test(w.surface)) || (w.pos === '助詞' && /^[ただ]り$/.test(w.surface)) || /^(てる|でる|とく|どく|ちゃう|じゃう|ちまう)$/.test(w.lemma))
const isIndependent = (w: Word) =>
  w.pos === '名詞' ? !/^(非自立|接尾|特殊)$/.test(w.sub1) : w.pos === '動詞' || w.pos === '形容詞' ? w.sub1 === '自立' : !/^(助詞|助動詞|記号)$/.test(w.pos)

/**
 * Groups words into accent phrases and works out where each one drops. Follows the standard
 * Tokyo rules for verbs, adjectives, particles and compounds; `accent` stays undefined when
 * the rules or the dictionary leave room for doubt.
 */
export function accentPhrases(words: Word[]): Phrase[] {
  const out: Phrase[] = []
  let p: Phrase | null = null
  let morae: string[] = []
  let acc = 0, known = true, kind: Kind = 'other', verb = { from: 0, accented: false, known: true }, soloFlatModifier = false
  const n = () => morae.length
  const close = () => {
    if (!p) return
    p.morae = n(); p.accent = known && acc <= n() ? acc : undefined
    if (p.morae) out.push(p)
    p = null
  }
  /** first drop in a phrase wins; uncertainty only matters while there is none */
  const drop = (at: number | undefined) => { if (acc) return; if (at === undefined) known = false; else if (known && at > 0) acc = at }
  const retreat = (at: number) => (at > 1 && isLongTail(morae[at - 1], morae[at - 2]) ? at - 1 : at)

  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1], prev = words[i - 1]
    if (!w.morae.length) { close(); continue }
    const verbCompound = isVerb(w) && isVerb(prev) && prev.cform === '連用形' && !/^(サ変|カ変)/.test(prev.ctype) && w.sub1 !== '接尾' && p
    const suruAfterNoun = w.lemma === 'する' && prev?.pos === '名詞' && prev.sub1 === 'サ変接続' && p
    const nounCompound = w.pos === '名詞' && w.sub1 !== '代名詞' && w.sub1 !== '副詞可能' && kind === 'noun' && prev?.pos === '名詞' && !/^(代名詞|副詞可能|非自立)$/.test(prev.sub1) && w.sub1 !== '非自立' && p
    if (!p || ((isIndependent(w) || w.lemma === 'いい' || w.lemma === 'よい') && prev?.pos !== '接頭詞' && !verbCompound && !suruAfterNoun && !nounCompound && !soloFlatModifier) || w.pos === '接頭詞') {
      close()
      p = { from: i, to: i, morae: 0 }; morae = []; acc = 0; known = true; kind = 'other'
    }
    p.to = i
    const before = n(), len = w.morae.length, a = w.accent
    morae.push(...w.morae)
    const lemma = w.lemma
    soloFlatModifier = w.pos === '連体詞' && a === 0 && before === 0 && /^[こそあど]の$/.test(w.surface)

    if (w.pos === '動詞' || (w.pos === '助動詞' && /^(れる|られる|せる|させる)$/.test(lemma))) {
      const suffix = w.sub1 === '接尾' && /^(れる|られる|せる|させる)$/.test(lemma)
      const lemmaLen = lemmaMorae(w)
      let from = before, D = a
      if (suffix || verbCompound) {
        from = verb.from
        D = verbCompound || verb.accented ? before - from + lemmaLen - 1 : verb.known ? 0 : undefined
      }
      verb = { from, accented: !!D, known: D !== undefined }
      kind = 'verb'
      const ichidan = !/^五段/.test(w.ctype), stem = n() - from, nl = next?.lemma ?? ''
      const nextVerbal = next && ((isVerb(next) && w.cform === '連用形') || (isVerb(next) && next.sub1 === '接尾'))
      if (nl === 'ます' || nl === 'たい' || nl === 'なさる' || nextVerbal) { /* the following word decides */ }
      else if (D === 0) drop(0)
      else if (D === undefined) drop(undefined)
      else if (w.cform === '未然ウ接続') drop(from + stem)
      else if (/^未然/.test(w.cform)) drop(from + stem)
      else if (/^連用/.test(w.cform)) {
        if (next && /^(ながら|つつ|そう|がち|やすい|にくい|づらい)$/.test(nl || next.surface)) drop(/^(ながら|つつ|そう|がち)$/.test(next.surface) ? undefined : 0)
        else drop(from + (ichidan ? Math.max(1, D - 1) : D))
      } else drop(from + Math.min(D, stem))
      if (D === 0 && next && /^(ながら|つつ|そう|がち)$/.test(next.surface) && w.cform === '連用形') known = acc > 0
      continue
    }
    if (w.pos === '形容詞') {
      const adverb = w.adverbAccent, D = /^(やすい|にくい|づらい|がたい)$/.test(lemma) && isVerb(prev) ? lemmaMorae(w) - 1 : a, L = lemmaMorae(w)
      if (/^連用テ/.test(w.cform) && adverb && next?.surface !== 'て') drop(before + adverb)
      else if (D === undefined) drop(undefined)
      else if (/^(基本形|体言接続)$/.test(w.cform)) { if (D) drop(before + D); else if (next && next.pos !== '名詞' && !/^[ね、]$/.test(next.surface)) drop(next.lemma === 'です' ? n() - 1 : undefined) }
      else if (L === 2 || w.surface === lemma) drop(before + 1)
      else if (!D && /^連用テ/.test(w.cform)) drop(next?.surface === 'て' ? n() - 1 : 0)
      else if (!D && /^(連用タ|仮定)/.test(w.cform)) drop(n() - 2)
      else drop(undefined)
      kind = 'adj'
      continue
    }
    if (w.pos === '助動詞') {
      if (lemma === 'ます') drop(before + (/^(ませ|ましょ)$/.test(w.surface) ? 2 : 1))
      else if (lemma === 'たい') drop(before + 1)
      else if (lemma === 'です') drop(before + (w.surface === 'でしょ' ? 2 : 1) )
      else if (lemma === 'だ' && w.surface === 'だろ') drop(kind === 'verb' ? undefined : before + 2)
      else if (lemma === 'だ' && w.surface === 'だっ') drop(before + 1)
      else if (lemma === 'だ' && w.surface === 'なら') drop(kind === 'verb' ? undefined : before + 1)
      else if (lemma === 'ない') { if (!/^(ない|なく)$/.test(w.surface) || (w.surface === 'なく' && next?.surface === 'て')) drop(before + 1) }
      else if (lemma === 'らしい') drop(before + 2)
      else if (/^(ぬ|ん)$/.test(lemma) || w.surface === 'ず') drop(before)
      else if (w.surface === 'たら' || w.surface === 'だら') drop(before + 1)
      else if (w.surface === 'う' || w.surface === 'よう') drop(before)
      else if (!/^(た|だ|な|で)$/.test(w.surface) && lemma !== 'ござる') drop(undefined)
      kind = lemma === 'た' || lemma === 'ない' ? 'verb' : 'aux'
      continue
    }
    if (w.pos === '助詞') {
      const s = w.surface
      if (kind === 'verb' || kind === 'aux') {
        if (/^(て|で|ちゃ|じゃ)$/.test(s)) kind = 'verb'
        else if (/^[ただ]り$/.test(s)) drop(before + 1)
        else if (s === 'ば') drop(before)
        else if (s === 'と') { if (w.sub1 !== '格助詞') drop(before) }
        else if (/^(ても|でも|ては|では)$/.test(s)) drop(before + 1)
        else if (s in AFTER_VERB && !(prev?.lemma === 'ない' && AFTER_VERB[s] === 0)) { const r = AFTER_VERB[s]; if (r !== null) drop(before + r) }
        else drop(undefined)
      } else if (kind === 'adj') { if (!/^(ね|に|も|は|と)$/.test(s)) drop(undefined) }
      else {
        // 山の, 日本の: a drop on the last mora (or just before a final ん or long vowel) disappears before の
        if (s === 'の' && kind === 'noun' && acc && !/^(次|明日)$/.test(prev!.surface) && before > 1 && (acc === before || (acc === before - 1 && before > 2 && isLongTail(morae[before - 1], morae[before - 2])))) acc = 0
        else if (kind === 'particle' && /^(は|も)$/.test(s)) drop(before)
        else if (s in AFTER_NOUN) { const r = AFTER_NOUN[s]; if (r !== null) drop(before + r) }
        else if (/^(でも|とも|には|では|とは|にも)$/.test(s)) drop(before + 1)
        else drop(undefined)
        kind = 'particle'
      }
      continue
    }
    if (w.pos === '名詞' && before > 0) {
      const s = w.surface
      if (w.sub1 === '接尾') {
        if (KEEP_SUFFIX.has(s)) { /* unchanged */ }
        else if (/^(たち|達|ら|がた|方)$/.test(s)) { if (known && !acc) acc = retreat(before) }
        else if (FLAT_SUFFIX.has(s)) { acc = 0; known = true }
        else if (PRE_SUFFIX.has(s)) { acc = retreat(before); known = true }
        else if (s === 'そう') known = acc > 0
        else { acc = 0; known = false }
      } else if (nounCompound) {
        if (len >= 3 && a !== undefined) { known = true; acc = a === 0 || a >= len - (isLongTail(morae[n() - 1], morae[n() - 2]) ? 1 : 0) ? before + 1 : before + a }
        else { acc = 0; known = false }
      } else if (/^[んの]$/.test(s)) drop(kind === 'adj' ? undefined : before)
      else if (s === 'とき' || s === '時') drop(undefined)
      else if (s === 'ところ' || s === '所') drop(0)
      else if (s === 'よう' || s === '様' || s === 'そう' || s === 'みたい') drop(before + 1)
      else drop(a === undefined ? undefined : a && before + a)
      kind = 'noun'
      continue
    }
    if (w.pos === '接頭詞' && next?.pos === '名詞') { known = false; kind = 'noun'; continue }
    drop(a === undefined ? undefined : a && before + a)
    kind = w.pos === '名詞' ? 'noun' : 'other'
  }
  close()
  return out
}
/** Morae in the dictionary form, worked out from the inflected one. */
function lemmaMorae(w: Word): number {
  const kanaTail = (s: string) => /[ぁ-ゖ]*$/.exec(s)![0]
  if (w.surface === w.lemma) return w.morae.length
  const kanji = [...w.surface].length - [...kanaTail(w.surface)].length
  if (/^カ変/.test(w.ctype) || /^サ変/.test(w.ctype)) return splitMorae(kanaTail(w.lemma)).length + (/^[来為]/.test(w.lemma) ? 1 : 0)
  const head = w.morae.length - splitMorae(kanaTail(w.surface)).length
  return kanji ? head + splitMorae(kanaTail(w.lemma)).length : splitMorae(w.lemma).length
}
