/** Teaches the word cutter words that its dictionary lacks, and rules about which word stands where.
 *
 *  Yomitan looks for the longest text that some dictionary explains, and takes endings off by rules to get there. That works when
 *  somebody points at the beginning of a word. Yokuyo has to cut whole lines, so it does the same one step earlier: whatever a dictionary
 *  or a rule knows is laid out beside the words of IPADIC, and the most likely way through the whole sentence wins. */
import type Tokenizer from 'kuromoji/src/Tokenizer.js'
import type { ViterbiLattice, ViterbiNode } from 'kuromoji/src/Tokenizer.js'
import { usualParent } from '@shared/parents'
import type { AccentDict } from './accent'
import { isKana, toHira } from './kana'
import { DE_FOLLOWS, NEVER, READ_AS, RULES, RUN_TOGETHER, SLANG, STANDS_ALONE, TE_FOLLOWS, UNFIT, WHOLE, YAGARU_FOLLOWS, type WordRule } from './word-rules'

/** [surface, part of speech, three details, kind of inflection, form, dictionary form, reading, as said] */
type Features = string[]
const POS = 1, CTYPE = 5, FORM = 6, LEMMA = 7, READING = 8, SAID = 9
const KANJI = /[\p{Script=Han}々]/u
/** in the middle of a run of kanji or of a number */
const INSIDE = /[\p{Script=Han}々\p{N}]/u
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+$/u
const inflects = (f: Features): boolean => f[POS] === '動詞' || f[POS] === '形容詞'
const toKata = (s: string): string => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))

/** the longest text in front of a verb that makes one word with it: 泣き in 泣きやむ */
const FRONT = 5
/** the longest noun that is looked for */
const LONGEST = 7
/** A word made from others is a little less likely than its last part alone, but far likelier than both beside each other. */
const JOINED = 1500
/** What an unknown everyday word costs: more than one of IPADIC, less than the nonsense it is otherwise cut into. */
const SLANG_COST = 4500
const NOUN_COST = 6500
/** An everyday word that is nothing but itself: cheaper than any two characters. */
const WHOLE_COST = 500
/** What runs together is no rarer than what it stands for. */
const TOGETHER = 3500

/** すげえ is すごい, つめてえ is つめたい: what the last kana before え was. */
const LAZY: Record<string, string[]> = { え: ['あ', 'お', 'わ', 'よ'], け: ['か', 'こ', 'く'], げ: ['が', 'ご', 'ぐ'], せ: ['さ', 'そ'], ぜ: ['ざ'], て: ['た', 'と'], で: ['だ', 'ど'], ね: ['な'], べ: ['ば'], め: ['ま'], れ: ['ら', 'ろ'] }

/** These go with whole words, not into them: 旅する is 旅 and する. */
const ALONE = /^(する|くる|来る|行く|いく|なさる|やる|がる|いう|言う|いる|ある)$/
/** お茶漬け and 夜更かし, but not いい人, 見る目 or 付けたり */
const NOUN = /[いきしちみりぎじびえけせねめれげべず]$|[^のるいうくすつぬむぶぐたな][\p{Script=Han}]$/u

/** Verbs that IPADIC lists but that are forms of others */
const MADE_UP = /[わかがたなばまら](す|れる)$|[いっし]とく$/
/** What only follows a verb: なきゃ, といて */
const VERB_GOES_ON = /^(ねえ|ねぇ|な[いか]|なきゃ|なく[てち]|て[るたいなんもはお]|た(?![めち])|ちゃ|と[いけ][てたま]|とく|ます|まし|ません)/
const YAGARU = /^やが[るっれ]/
/** What follows a noun and not a verb */
const NOUN_STANDS = /^(で[あすしはも]|だ|は|が|を|の|も|と(し|な|は)|から|まで|に(な|は|も|対|つ))/

interface Shape { surface: string; node: ViterbiNode; features: Features }

/** how many words of IPADIC are kept unpacked: a few MB */
const REMEMBERED = 20000

/** how much a form shares with its dictionary form */
const stemOf = (surface: string, lemma: string): number => { let n = 0; while (n < surface.length && surface[n] === lemma[n]) n++; return n }

/** Changes the tokenizer in place: everything that cuts a text or asks for other readings then knows the rules. */
export function teach(tokenizer: Tokenizer, accents: AccentDict): void {
  const build = tokenizer.getLattice.bind(tokenizer)
  const info = tokenizer.token_info_dictionary
  // Unpacking a word of IPADIC takes far longer than anything done with it here, and the same ones come back in every line.
  const unpack = info.getFeatures.bind(info), unpacked = new Map<string, Features>()
  const original = (id: string): Features => {
    let f = unpacked.get(id)
    if (!f) { if (unpacked.size > REMEMBERED) unpacked.clear(); f = unpack(id).split(','); unpacked.set(id, f) }
    return f
  }
  // IPADIC counts its words from 0, and -1 stands for the ends of a sentence.
  const made: string[] = [], ids = new Map<string, number>()
  info.getFeatures = (id) => (Number(id) < -1 ? made[-2 - Number(id)] : unpack(id))
  const idOf = (f: Features): number => {
    const key = f.join(',')
    let id = ids.get(key)
    if (id === undefined) { id = -2 - made.length; made.push(key); ids.set(key, id) }
    return id
  }
  const featuresOf = (n: ViterbiNode): Features => (Number(n.name) < -1 ? made[-2 - Number(n.name)].split(',') : original(String(n.name)))
  const known = (n: ViterbiNode): boolean => n.type === 'KNOWN'
  const add = (lattice: ViterbiLattice, like: ViterbiNode, start: number, length: number, f: Features, cost: number): void => {
    const end = start + length
    ;(lattice.nodes_end_at[end] ??= []).push({ ...like, name: idOf(f), cost, start_pos: start + 1, length, type: 'KNOWN', surface_form: f[0], prev: null, shortest_cost: Number.MAX_VALUE } as ViterbiNode)
  }

  /** Every form that a verb or adjective has in IPADIC, to give another word the same ones. */
  const shapesOf = (model: string): Shape[] => {
    const stem = model.length > 1 && !/^(たぶん|学生)$/.test(model) ? model.slice(0, -1) : model
    const texts = stem === model ? [model] : ['', ...'かがさただなばまらわきぎしじちぢにびみりいくぐすずつづぬぶむゆるうけげせぜてでねべめれえこごそぞとどのぼもろおっんゃ', 'かっ', 'かろ', 'けれ', 'きゃ', 'けりゃ', 'くっ', 'りゃ', 'きゃ'].map((e) => stem + e)
    const out: Shape[] = [], seen = new Set<string>()
    for (const surface of texts) for (const node of build(surface).nodes_end_at[surface.length] ?? []) {
      if (node.start_pos !== 1 || !known(node)) continue
      const features = original(String(node.name))
      const key = `${surface} ${features[FORM]}`
      if (features[LEMMA] !== model || seen.has(key)) continue
      seen.add(key)
      out.push({ surface, node, features })
    }
    return out
  }
  /** The slang, in all forms, by its first character. */
  const slang = new Map<string, Shape[]>()
  const slangAdjectives = new Set(SLANG.高い.map(([w]) => w))
  for (const [model, words] of Object.entries(SLANG)) {
    if (!words.length) continue
    const shapes = shapesOf(model)
    const cut = shapes.some((s) => s.surface !== model) ? 1 : 0
    const stem = model.slice(0, model.length - cut)
    for (const [word, reading] of words) for (const { surface, node, features } of shapes) {
      const end = surface.slice(stem.length), f = [...features]
      f[0] = word.slice(0, word.length - cut) + end; f[LEMMA] = word
      f[READING] = f[SAID] = toKata(reading.slice(0, reading.length - cut) + end)
      slang.set(f[0][0], [...(slang.get(f[0][0]) ?? []), { surface: f[0], node, features: f }])
    }
  }
  /** 飛んでく, 見てらんない, 食べちゃえ */
  const together = new Map<string, Shape[]>()
  {
    const alone = (text: string, fits: (f: Features) => boolean): Shape | undefined => {
      const all = (build(text).nodes_end_at[text.length] ?? []).filter((n) => n.start_pos === 1 && known(n)).map((node) => ({ surface: text, node, features: original(String(node.name)) }))
      return all.find((s) => fits(s.features))
    }
    const form = (end: string): RegExp => (end === '知ら' ? /^未然形$/ : /っ$/.test(end) ? /タ接続/ : end === '行け' ? /^命令/ : end === '買え' || end === '取れ' ? /^命令/ : end === '行か' ? /^未然形$/ : /./)
    for (const [surface, word, start, end] of RUN_TOGETHER) {
      const from = alone(start, (f) => f[2] === '非自立'), to = alone(end, (f) => f[POS] === '動詞' && f[2] === '自立' && form(end).test(f[FORM]))
      if (!from || !to) continue
      const f = [surface, '動詞', '非自立', '*', '*', to.features[CTYPE], to.features[FORM], word, toKata(surface), toKata(surface)]
      together.set(surface[0], [...(together.get(surface[0]) ?? []), { surface, node: { ...from.node, right_id: to.node.right_id }, features: f }])
    }
  }
  const adjective = shapesOf('高い').find((s) => s.surface === '高い')!
  const noun = shapesOf('学生')[0]
  const isAdjective = new Map<string, string | undefined>()
  /** the reading of an adjective, if there is one that is written like this */
  const adjectiveKana = (word: string): string | undefined => {
    if (!isAdjective.has(word)) {
      const node = (build(word).nodes_end_at[word.length] ?? []).find((n) => n.start_pos === 1 && known(n) && original(String(n.name))[POS] === '形容詞')
      isAdjective.set(word, node ? toHira(original(String(node.name))[READING]) : slangAdjectives.has(word) ? toHira(word) : undefined)
    }
    return isAdjective.get(word)
  }

  const wholes = new Map<string, Shape[]>()
  for (const [list, model] of [[WHOLE.nouns, noun], [WHOLE.adverbs, shapesOf('たぶん')[0]]] as const) for (const [word, kana] of list) {
    const f = [...model.features]
    f[0] = f[LEMMA] = word
    f[READING] = f[SAID] = toKata(kana)
    wholes.set(word[0], [...(wholes.get(word[0]) ?? []), { surface: word, node: model.node, features: f }])
  }

  function words(text: string, lattice: ViterbiLattice): void {
    const nodes = lattice.nodes_end_at.flatMap((l) => l ?? []).filter((n) => known(n) && n.length > 0)
    const has = new Set(nodes.map((n) => `${n.start_pos - 1} ${n.length}`))
    const hasNoun = (at: number, length: number): boolean => nodes.some((n) => n.start_pos - 1 === at && n.length === length && !inflects(featuresOf(n)))
    for (const n of nodes) {
      const at = n.start_pos - 1
      if (!at) continue
      let f: Features | undefined
      for (let from = at - 1; from >= Math.max(0, at - FRONT); from--) {
        const front = text.slice(from, at)
        if (!JAPANESE.test(front)) break
        // そう言う and 持ってくる are two words, however a dictionary lists them.
        if (/[てでとりうもん]$/.test(front) && !KANJI.test(front) || /[てでと]$/.test(front) || has.has(`${from} ${at - from + n.length}`)) continue
        f ??= featuresOf(n)
        if (!inflects(f) || ALONE.test(f[LEMMA])) break
        const lemma = front + f[LEMMA]
        if (!KANJI.test(lemma)) continue
        const kana = accents.entries(lemma)[0]?.kana
        if (!kana) continue
        // The reading of the form: what differs from the dictionary form is always kana.
        const surface = front + f[0]
        const same = stemOf(surface, lemma)
        const tail = lemma.slice(same), own = surface.slice(same)
        if (!kana.endsWith(tail) || (own && !isKana(own))) continue
        const read = toKata(kana.slice(0, kana.length - tail.length) + own)
        add(lattice, n, from, surface.length, [surface, ...f.slice(1, LEMMA), lemma, read, read], n.cost + JOINED)
      }
    }
    for (let at = 0; at < text.length; at++) {
      if (!INSIDE.test(text[at - 1] ?? '')) for (const { surface, node, features } of wholes.get(text[at]) ?? []) if (text.startsWith(surface, at)) add(lattice, node, at, surface.length, features, WHOLE_COST)
      for (const { surface, node, features } of slang.get(text[at]) ?? []) {
        if (text.startsWith(surface, at) && !has.has(`${at} ${surface.length}`)) add(lattice, node, at, surface.length, features, SLANG_COST)
      }
      for (const { surface, node, features } of together.get(text[at]) ?? []) {
        if (at && text.startsWith(surface, at) && !(/^[てで]/.test(surface) && /[っんしい][てで]$/.test(text.slice(0, at))) && (surface.startsWith('や') ? YAGARU_FOLLOWS : /^[でじ]/.test(surface) ? DE_FOLLOWS : TE_FOLLOWS).test(text.slice(0, at)) && (!/らん$/.test(surface) || /^(な|ね)/.test(text.slice(at + surface.length)))) add(lattice, node, at, surface.length, features, TOGETHER)
      }
      // Nouns with kana in them, which IPADIC cuts: お茶漬け, 夜更かし. Ones that end like a verb with て or a particle are left alone.
      for (let to = at + 2; noun && to <= Math.min(text.length, at + LONGEST); to++) {
        const word = text.slice(at, to)
        if (!JAPANESE.test(word)) break
        if (!KANJI.test(word) || !/[ぁ-ん]/.test(word) || !NOUN.test(word) || /[ただ]り$/.test(word)) continue
        const kana = accents.entries(word)[0]?.kana
        // 証し is written like a form of 証す, and only a noun where a noun stands: 証しである.
        if (kana && (has.has(`${at} ${word.length}`) ? (NOUN_STANDS.test(text.slice(to)) || (/^($|[。、！？!?])/.test(text.slice(to)) && /([のなるた]|[^\p{Script=Han}]い)$/u.test(text.slice(0, at)))) && !hasNoun(at, word.length) : word.length > 2)) add(lattice, noun.node, at, word.length, [word, ...noun.features.slice(1, LEMMA), word, toKata(kana), toKata(kana)], NOUN_COST)
      }
      // すげえ, やべぇ, うるせー
      const lazy = LAZY[text[at]]
      if (lazy && adjective && /^[えぇー]/.test(text.slice(at + 1))) {
        for (let from = Math.max(0, at - 4); from < at; from++) {
          const front = text.slice(from, at), surface = text.slice(from, at + 2)
          if (!JAPANESE.test(front) || has.has(`${from} ${surface.length}`)) continue
          const lemma = lazy.map((k) => `${front}${k}い`).find(adjectiveKana)
          if (!lemma) continue
          const read = toKata(adjectiveKana(lemma)!.slice(0, -2) + surface.slice(-2).replace('ぇ', 'え'))
          add(lattice, adjective.node, from, surface.length, [surface, ...adjective.features.slice(1, LEMMA), lemma, read, read], SLANG_COST)
          break
        }
      }
    }
  }

  /** ヤバい, キレる and デカかった are words that are otherwise written in hiragana. */
  function katakana(text: string, lattice: ViterbiLattice): void {
    if (!/[ァ-ヶ][ぁ-ん]/.test(text)) return
    const plain = text.replace(/[ァ-ヶ]+(?=[ぁ-ん])/g, (s) => (s.length < 5 ? toHira(s) : s))
    if (plain === text) return
    const other = build(plain)
    words(plain, other)
    for (const n of other.nodes_end_at.flatMap((l) => l ?? [])) {
      const at = n.start_pos - 1, surface = text.slice(at, at + n.length)
      if (!known(n) || !/^[ァ-ヶ]+[ぁ-ん]+$/.test(surface) || /[ァ-ヶ]{2}[さしすせ]/.test(surface) || /[ァ-ヶー]/.test(text[at - 1] ?? '')) continue
      const f = featuresOf(n)
      if (!inflects(f) || f[2] === '接尾') continue
      const kata = /^[ァ-ヶ]+/.exec(surface)![0].length
      add(lattice, n, at, n.length, [surface, ...f.slice(1, LEMMA), toKata(f[LEMMA].slice(0, kata)) + f[LEMMA].slice(kata), ...f.slice(READING)], n.cost - 1000)
    }
  }

  /** 休まれる is only a form of 休む, while 伸び上がれる is one of 伸び上がる and つかれる is 疲れる in kana. */
  const madeUp = (lemma: string): boolean => {
    if (lemma.endsWith('とく')) return true
    // In kana it is far more often a word of its own, such as ながれる. Only なれる is mostly from なる.
    if (!KANJI.test(lemma)) return lemma === 'なれる'
    if (accents.entries(lemma).length) return false
    if (!lemma.endsWith('れる')) return true
    const stem = lemma.slice(0, -2), u = { わ: 'う', か: 'く', が: 'ぐ', さ: 'す', た: 'つ', な: 'ぬ', ば: 'ぶ', ま: 'む', ら: 'る' }[stem.at(-1)!]
    return !!u && accents.entries(stem.slice(0, -1) + u).length > 0
  }
  const rulesFor = new Map<string, WordRule[]>()
  for (const r of RULES) rulesFor.set(r.text, [...(rulesFor.get(r.text) ?? []), r])
  function rules(text: string, lattice: ViterbiLattice): void {
    /** places where a reading is settled, and what has it already */
    const reads = new Map<string, { read: string; best: ViterbiNode; found: boolean }>()
    for (const n of lattice.nodes_end_at.flatMap((l) => l ?? [])) {
      if (!known(n) || !n.length) continue
      const at = n.start_pos - 1, surface = text.slice(at, at + n.length), mine = rulesFor.get(surface)
      const order = 'えけげせてねべめれ'.includes(surface[surface.length - 1])
      if (!mine && !order && !/[きぎちにびみりい]$/.test(surface) && !KANJI.test(surface)) continue
      const f = featuresOf(n), before = text.slice(0, at), after = text.slice(at + n.length), kana = toHira(f[READING] ?? '')
      const rule = mine?.find((r) => (!r.word || r.word === f[LEMMA]) && (!r.kana || r.kana.test(kana)) && (!r.pos || r.pos.test(`${f[POS]},${f[POS + 1]}`))
        && (!r.before || r.before.test(before)) && (!r.after || r.after.test(after)) && !r.notBefore?.test(before) && !r.notAfter?.test(after))
      if (rule?.read) {
        const key = `${at} ${n.length}`, had = reads.get(key)
        // 後 as in 食べた後 is only listed as のち, so it takes the reading rather than losing its place.
        const loose = kana !== rule.read && f[POS] === '名詞' && f[2] === '非自立'
        if (loose) n.name = idOf([...f.slice(0, READING), toKata(rule.read), toKata(rule.read)])
        const fits = loose || kana === rule.read
        reads.set(key, { read: rule.read, best: !had || n.cost < had.best.cost ? { ...n } : had.best, found: fits || !!had?.found })
        if (!fits) n.cost += UNFIT
      } else if (rule) n.cost += rule.cost ?? 0
      const usual = READ_AS[f[LEMMA]]
      if (usual) {
        const same = stemOf(surface, f[LEMMA])
        const read = toKata(usual.slice(0, usual.length - (f[LEMMA].length - same)) + surface.slice(same))
        n.name = idOf([...f.slice(0, READING), read, read])
      }
      // 降りてる is no 降る: only 降って is. And 押して in 押してない is the verb, not the adverb.
      if (f[CTYPE]?.startsWith('五段') && !f[CTYPE].startsWith('五段・サ行') && f[FORM] === '連用形' && /^(て(?!ん)|た(?![いくがけ])|ちゃ)/.test(after)) n.cost += NEVER
      if (/[てで]$/.test(surface) && n.length > 1 && !inflects(f) && (KANJI.test(surface) || surface === 'もって') && /^(な[いかくけ]|[るろ]|た(?![くめ])|ま[すし])/.test(after)) n.cost += NEVER
      // 買わされた is 買う, and there is no 買わす; the same goes for 休まれる and 書いとく.
      if (/^五段・サ行|^一段|^五段・カ行/.test(f[CTYPE] ?? '') && (f[2] === '自立' || f[LEMMA].endsWith('とく')) && MADE_UP.test(f[LEMMA]) && madeUp(f[LEMMA]) && !(f[LEMMA] === 'なれる' && /^て(き|く|る|い|な)/.test(after))) n.cost += NEVER
      // 楽しんでた is 楽しむ, and not 楽しい
      if (f[POS] === '形容詞' && f[FORM] === 'ガル接続' && /^ん[でだ]/.test(after)) n.cost += NEVER
      // 答えなきゃ and 始めといて are verbs, though 答え and 始め are nouns as well.
      if (f[POS] === '名詞' && /[いきぎしちにびみりえけげせてでねべめれ]$/.test(surface) && (VERB_GOES_ON.test(after) || YAGARU.test(after))) {
        const verb = lattice.nodes_end_at[at + n.length]?.some((x) => { if (x.start_pos !== n.start_pos || !known(x)) return false; const g = featuresOf(x); return g[POS] === '動詞' && (g[CTYPE] === '一段' || YAGARU.test(after)) })
        if (verb) n.cost += NEVER
      }
      if (order && f[CTYPE] === '一段' && STANDS_ALONE.test(after) && f[LEMMA] === `${surface}る` && usualParent(f[LEMMA])) n.cost += NEVER
    }
    for (const [key, { read, best, found }] of reads) {
      if (found) continue
      const f = featuresOf(best), [at, length] = key.split(' ').map(Number)
      add(lattice, best, at, length, [...f.slice(0, READING), toKata(read), toKata(read)], best.cost)
    }
  }

  tokenizer.getLattice = (text) => {
    const lattice = build(text)
    words(text, lattice)
    katakana(text, lattice)
    rules(text, lattice)
    return lattice
  }
}
