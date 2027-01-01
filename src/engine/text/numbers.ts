import { toHira } from './kana'
const DIGIT = ['ゼロ', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'].map(toHira)
const KANJI_DIGIT = '〇一二三四五六七八九'
export const isNumberText = (s: string) => /^[0-9０-９〇零一二三四五六七八九十百千万億兆.,．，]+$/.test(s)

/** Value of Arabic or kanji numerals, or null. */
export function parseNumber(s: string): number | null {
  const t = s.normalize('NFKC').replace(/,/g, '')
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  if (/^[〇一二三四五六七八九]{2,}$/.test(t)) return Number([...t].map((c) => KANJI_DIGIT.indexOf(c)).join(''))
  let total = 0, section = 0, digit: number | null = null
  for (const m of t.matchAll(/\d+(?:\.\d+)?|./g)) {
    const c = m[0], d = /^\d/.test(c) ? Number(c) : c === '零' ? 0 : KANJI_DIGIT.indexOf(c)
    if (d >= 0) { if (digit !== null) return null; digit = d; continue }
    const small = { 十: 10, 百: 100, 千: 1000 }[c], big = { 万: 1e4, 億: 1e8, 兆: 1e12 }[c]
    if (small) { section += (digit ?? 1) * small; digit = null } else if (big) { total += (section + (digit ?? 0) || 1) * big; section = 0; digit = null } else return null
  }
  // 1.1万 is 11000 and not 11000.000000000002
  return Math.round((total + section + (digit ?? 0)) * 1e3) / 1e3
}
const UNIT: Record<string, string> = { 十: 'じゅう', 百: 'ひゃく', 千: 'せん', 万: 'まん', 億: 'おく', 兆: 'ちょう' }
export function numberToKana(s: string): string {
  const t = s.normalize('NFKC').replace(/,/g, '')
  // 1.5万 is said as written, いってんごまん, and not as 15000
  const part = /^(.*[万億兆])?(\d+\.\d+)([十百千万億兆]+)$/.exec(t)
  if (part) return (part[1] ? numberToKana(part[1]) : '') + numberToKana(part[2]) + [...part[3]].map((c) => UNIT[c]).join('')
  const v = parseNumber(s)
  if (v === null || !Number.isFinite(v) || v >= 1e16 || /^0\d/.test(t)) return [...t].map((c) => DIGIT[Number(c)] ?? (c === '.' ? 'てん' : '')).join('')
  const [int, frac] = String(/^\d+(\.\d+)?$/.test(t) ? t : v).split('.')
  // 1000 is せん, but a written 1千 or 一千 is いっせん
  const oneThousand = /(^|[万億兆])[1一]千[^万億兆]*$/.test(t)
  let n = Number(int), out = ''
  if (!n) out = 'ぜろ'
  const units: [number, string][] = [[1e12, 'ちょう'], [1e8, 'おく'], [1e4, 'まん'], [1, '']]
  for (const [u, name] of units) {
    let part = Math.floor(n / u)
    n %= u
    if (!part) continue
    let r = ''
    const th = Math.floor(part / 1000), hu = Math.floor((part % 1000) / 100), te = Math.floor((part % 100) / 10), one = part % 10
    if (th) r += th === 1 ? (u > 1 || oneThousand ? 'いっせん' : 'せん') : th === 3 ? 'さんぜん' : th === 8 ? 'はっせん' : DIGIT[th] + 'せん'
    if (hu) r += hu === 1 ? 'ひゃく' : hu === 3 ? 'さんびゃく' : hu === 6 ? 'ろっぴゃく' : hu === 8 ? 'はっぴゃく' : DIGIT[hu] + 'ひゃく'
    if (te) r += (te === 1 ? '' : DIGIT[te]) + 'じゅう'
    if (one) r += DIGIT[one]
    if (u === 1e12 && /(いち|はち|じゅう)$/.test(r)) r = r.replace(/いち$/, 'いっ').replace(/はち$/, 'はっ').replace(/じゅう$/, 'じゅっ')
    out += r + name
  }
  if (frac) out = out.replace(/いち$/, 'いっ').replace(/はち$/, 'はっ').replace(/じゅう$/, 'じゅっ')
  return out + (frac ? 'てん' + [...frac].map((c) => DIGIT[Number(c)]).join('') : '')
}

const DAYS: Record<number, string> = { 1: 'ついたち', 2: 'ふつか', 3: 'みっか', 4: 'よっか', 5: 'いつか', 6: 'むいか', 7: 'なのか', 8: 'ようか', 9: 'ここのか', 10: 'とおか', 14: 'じゅうよっか', 20: 'はつか', 24: 'にじゅうよっか' }
const THINGS = ['', 'ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ']
const H_TO_B: Record<string, string> = { は: 'ば', ひ: 'び', ふ: 'ぶ', へ: 'べ', ほ: 'ぼ' }
const H_TO_P: Record<string, string> = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' }
/** One and two of these are ひと and ふた: 一口, 二箱. A school class is 1組 いちくみ in digits, the pair is 一組 ひとくみ. */
const NATIVE: Record<string, string> = Object.fromEntries('晩:ばん 皿:さら 口:くち 箱:はこ 切れ:きれ 粒:つぶ 袋:ふくろ 束:たば 株:かぶ 桁:けた 握り:にぎり 通り:とおり 声:こえ 瓶:びん 缶:かん 筋:すじ つまみ:つまみ 駅:えき 房:ふさ 棟:むね 針:はり 揃い:そろい'.split(' ').map((w) => w.split(':')))
const DIGITS = /^[0-9０-９〇一二三四五六七八九十百千万億兆.,．，]+/
/** What is counted in 10時 or 三回, '' for a number alone; undefined for anything else. */
export const counterOf = (s: string): string | undefined => { const n = DIGITS.exec(s)?.[0]; return n === undefined || (parseNumber(n) === null && !/^[0-9０-９]/.test(n)) ? undefined : s.slice(n.length) }
/** Other ways to write the number in it: ２階 and 2階 are 二階. */
export function numberSpellings(s: string): string[] {
  const rest = counterOf(s)
  if (rest === undefined) return []
  const num = s.slice(0, s.length - rest.length), v = parseNumber(num)
  return [...new Set([num.normalize('NFKC'), fullWidthDigits(num), v === null ? '' : kanjiNumber(v)].filter(Boolean).map((n) => n + rest))].filter((w) => w !== s)
}
/** Reading of number + counter with the usual sound changes: 三本 さんぼん, 八回 はっかい, 四時 よじ. */
export function withCounter(num: string, counter: string, counterReading: string): string {
  const v = parseNumber(num)
  let n = numberToKana(num), c = toHira(counterReading)
  if (v === null || !Number.isInteger(v)) return n + c
  const native = NATIVE[counter] ?? (counter === '組' && /^[一二]$/.test(num) ? 'くみ' : '')
  if (native && (v === 1 || v === 2)) return (v === 1 ? 'ひと' : 'ふた') + native
  if (counter === '組' && (v === 1 || v === 2)) return n + 'くみ'
  const last = v % 10
  if (counter === '日' && DAYS[v]) return DAYS[v]
  if (counter === 'つ' && THINGS[v]) return THINGS[v]
  if (counter === '人') { if (v === 1) return 'ひとり'; if (v === 2) return 'ふたり'; c = 'にん' }
  if (counter === '日') c = 'にち'
  if (counter === '月') c = 'がつ'
  if (counter === '分') c = 'ふん'
  if (last === 4 && /^(時|時間|人|年|年間|円|年生)$/.test(counter)) return n.replace(/よん$/, 'よ') + c
  if (counter === '月' && last === 4) return n.replace(/よん$/, 'し') + c
  if (last === 7 && /^(時|時間|月)$/.test(counter)) return n.replace(/なな$/, 'しち') + c
  if (last === 9 && /^(時|時間|月)$/.test(counter)) return n.replace(/きゅう$/, 'く') + c
  const h = /^[はひふへほ]/.test(c), k = /^[かきくけこ]/.test(c), s = /^[さしすせそ]/.test(c), t = /^[たちつてと]/.test(c), p = /^[ぱぴぷぺぽ]/.test(c)
  const toP = () => { if (h) c = H_TO_P[c[0]] + c.slice(1) }
  if (/いち$/.test(n) && (h || k || s || t || p)) { n = n.replace(/いち$/, 'いっ'); toP() }
  else if (/はち$/.test(n) && (h || k || s || t || p)) { n = n.replace(/はち$/, 'はっ'); toP() }
  else if (/じゅう$/.test(n) && (h || k || s || t || p)) { n = n.replace(/じゅう$/, 'じゅっ'); toP() }
  else if (/ろく$/.test(n) && (h || k || p)) { n = n.replace(/ろく$/, 'ろっ'); toP() }
  else if (/ひゃく$/.test(n) && (h || k || p)) { n = n.replace(/ひゃく$/, 'ひゃっ'); toP() }
  else if (/(さん|よん|[せぜ]ん|まん)$/.test(n) && h) c = (counter === '分' || counter === '泊' ? H_TO_P : /さん$/.test(n) || /([せぜ]ん|まん)$/.test(n) ? H_TO_B : { [c[0]]: c[0] })[c[0]] + c.slice(1)
  else if (/さん$/.test(n) && /^(階|軒)$/.test(counter)) c = c.replace(/^か/, 'が').replace(/^け/, 'げ')
  return n + c
}
const FULL = '０１２３４５６７８９'
export const fullWidthDigits = (s: string) => { const v = parseNumber(s); return v === null ? s : [...String(v)].map((c) => FULL[Number(c)] ?? c).join('') }
export function kanjiNumber(v: number): string {
  if (!Number.isInteger(v) || v <= 0 || v >= 10000) return ''
  let s = ''
  for (const [u, c] of [[1000, '千'], [100, '百'], [10, '十']] as const) { const d = Math.floor(v / u); v %= u; if (d) s += (d > 1 ? KANJI_DIGIT[d] : '') + c }
  return s + (v ? KANJI_DIGIT[v] : '')
}
