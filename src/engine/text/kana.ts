export const toHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
export const toKata = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
export const isKana = (s: string) => /^[ぁ-ゖァ-ヺーゝゞヽヾ]+$/.test(s)

const COMBINES: [RegExp, string][] = [
  [/[きぎしじちぢにひびぴみりぃ]/, 'ゃゅょぇ'],
  [/[うゔふつ]/, 'ぁぃぇぉゅ'],
  [/[てで]/, 'ぃゅ'], [/[とど]/, 'ぅ'], [/[くぐ]/, 'ぁぃぇぉゎ'], [/[すず]/, 'ぃ'], [/い/, 'ぇ'],
]
/** Splits kana into morae: small ya/yu/yo and foreign combinations join, っ ん ー stand alone. */
export function splitMorae(kana: string): string[] {
  const out: string[] = []
  for (const c of kana) {
    const h = toHira(c), prev = out.length ? toHira(out[out.length - 1]) : ''
    if (!isKana(c)) continue
    if (prev.length === 1 && /[ぁぃぅぇぉゃゅょゎ]/.test(h) && COMBINES.some(([a, b]) => a.test(prev) && b.includes(h))) out[out.length - 1] += c
    else out.push(c)
  }
  return out
}

const BASE: Record<string, string> = {}
const rows = `あ a い i う u え e お o か ka き ki く ku け ke こ ko が ga ぎ gi ぐ gu げ ge ご go さ sa し shi す su せ se そ so ざ za じ ji ず zu ぜ ze ぞ zo
た ta ち chi つ tsu て te と to だ da ぢ ji づ zu で de ど do な na に ni ぬ nu ね ne の no は ha ひ hi ふ fu へ he ほ ho ば ba び bi ぶ bu べ be ぼ bo
ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ま ma み mi む mu め me も mo や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa ゐ i ゑ e を o ん n ゔ vu
ぁ a ぃ i ぅ u ぇ e ぉ o ゃ ya ゅ yu ょ yo ゎ wa うぁ wa うぃ wi うぇ we うぉ wo いぇ ye ゔぁ va ゔぃ vi ゔぇ ve ゔぉ vo ゔゅ vyu ふぁ fa ふぃ fi ふぇ fe ふぉ fo ふゅ fyu
つぁ tsa つぃ tsi つぇ tse つぉ tso てぃ ti でぃ di てゅ tyu でゅ dyu とぅ tu どぅ du くぁ kwa くぃ kwi くぇ kwe くぉ kwo くゎ kwa ぐぁ gwa ぐぃ gwi ぐぇ gwe ぐぉ gwo すぃ si ずぃ zi
しぇ she じぇ je ちぇ che ゕ ka ゖ ke`.split(/\s+/)
for (let i = 0; i < rows.length; i += 2) BASE[rows[i]] = rows[i + 1]
for (const [k, r] of Object.entries({ き: 'ky', ぎ: 'gy', に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry', し: 'sh', じ: 'j', ち: 'ch', ぢ: 'j' }))
  for (const [s, v] of Object.entries({ ゃ: 'a', ゅ: 'u', ょ: 'o', ぇ: 'e' })) BASE[k + s] ??= r + v

/**
 * Hepburn. ー becomes a macron; おう and えい are written out ("toukyou") because kana alone
 * can't tell a long vowel from two separate ones (思う). A lone っ gives an apostrophe.
 */
export function toRomaji(kana: string): string {
  const m = splitMorae(kana).map(toHira)
  const parts = m.map((x) => BASE[x] ?? (x === 'っ' || x === 'ー' ? x : ''))
  let out = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], next = parts[i + 1] ?? ''
    if (p === 'っ') out += /^ch/.test(next) ? 't' : /^[bcdfghjkpstvwyzr]/.test(next) ? next[0] : "'"
    else if (p === 'ー') out = /[aiueo]$/.test(out) ? out.slice(0, -1) + { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' }[out.slice(-1)]! : out + '-'
    else if (m[i] === 'ん') out += /^[aiueoy]/.test(next) ? "n'" : 'n'
    else out += p
  }
  return out
}

const LETTERS = 'エー ビー シー ディー イー エフ ジー エイチ アイ ジェー ケー エル エム エヌ オー ピー キュー アール エス ティー ユー ブイ ダブリュー エックス ワイ ゼット'.split(' ')
const ROMAJI = Object.fromEntries(Object.entries(BASE).filter(([k]) => !/[ぁぃぅぇぉゃゅょゎゐゑをゕゖぢづ]$/.test(k) || k.length > 1).map(([k, v]) => [v, k]))
Object.assign(ROMAJI, { si: 'し', ti: 'ち', tu: 'つ', hu: 'ふ', zi: 'じ', la: 'ら', li: 'り', lu: 'る', le: 'れ', lo: 'ろ', c: 'く', ca: 'か', co: 'こ', cu: 'く', ce: 'せ', ci: 'し' })
/** A guess at how a Latin word is said in Japanese, so that timing has something to hold on to. */
export function latinToKana(word: string): string {
  const w = word.normalize('NFKC').replace(/[^A-Za-z]/g, '')
  if (!w) return ''
  const known = KNOWN_WORDS[w.toLowerCase()]
  if (known) return known
  if (w === w.toUpperCase() || w.length === 1) return w.length <= 6 ? [...w.toUpperCase()].map((c) => LETTERS[c.charCodeAt(0) - 65]).join('') : ''
  const s = w.toLowerCase()
  let out = ''
  for (let i = 0; i < s.length;) {
    let n = 3
    while (n && !ROMAJI[s.slice(i, i + n)]) n--
    if (n) { out += ROMAJI[s.slice(i, i + n)]; i += n; continue }
    const c = s[i]
    if (c === s[i + 1] && !/[aeiou]/.test(c)) out += 'っ'
    else out += { t: 'と', d: 'ど', n: 'ん', m: 'む', l: 'る', r: 'る', s: 'す', x: 'くす', b: 'ぶ', p: 'ぷ', k: 'く', q: 'く', g: 'ぐ', f: 'ふ', v: 'ぶ', w: 'う', h: '', j: 'じ', y: 'い', z: 'ず' }[c] ?? ''
    i++
  }
  return toKata(out)
}
/** What someone types to find a word: hashi, toukyou, tōkyō, konnichiwa. Null when it isn't romaji. */
export function romajiToKana(text: string): string | null {
  const s = text.normalize('NFC').toLowerCase().replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu').replace(/[ēê]/g, 'ei').replace(/[ōô]/g, 'ou').replace(/[\s-]/g, '').replace(/’/g, "'")
  let out = ''
  for (let i = 0; i < s.length;) {
    // kanna, konna: the n before n is ん unless a vowel follows only the second
    if (s[i] === 'n' && (i + 1 === s.length || !/[aiueoy]/.test(s[i + 1]))) { out += 'ん'; i += s[i + 1] === "'" ? 2 : 1; continue }
    if (/[bcdfghjkpstvwyzr]/.test(s[i]) && (s[i] === s[i + 1] || s.startsWith('tch', i))) { out += 'っ'; i++; continue }
    let n = 3
    while (n && !ROMAJI[s.slice(i, i + n)]) n--
    if (!n || /^[bcdfghjkpqstvwxyzrlm]$/.test(s.slice(i, i + n))) return null
    out += ROMAJI[s.slice(i, i + n)]
    i += n
  }
  return out || null
}
const KNOWN_WORDS: Record<string, string> = {
  youtube: 'ユーチューブ', ok: 'オーケー', google: 'グーグル', twitter: 'ツイッター', instagram: 'インスタグラム', line: 'ライン', iphone: 'アイフォーン', app: 'アプリ',
  apple: 'アップル', amazon: 'アマゾン', netflix: 'ネットフリックス', game: 'ゲーム', live: 'ライブ', love: 'ラブ', music: 'ミュージック', japan: 'ジャパン', tokyo: 'トーキョー',
  hello: 'ハロー', the: 'ザ', and: 'アンド', you: 'ユー', we: 'ウィー', my: 'マイ', web: 'ウェブ', vs: 'バーサス', no: 'ノー', yes: 'イエス', tiktok: 'ティックトック',
}
