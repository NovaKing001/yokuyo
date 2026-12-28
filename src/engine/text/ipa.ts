/**
 * Kana to IPA, the way standard Tokyo Japanese is usually written down. Needs nothing but kana.
 *
 * Give it a whole word or phrase: ん and っ take the shape of the sound after them, い and う are whispered
 * between voiceless sounds, and ざ and じ begin with a stop only at the start and after ん and っ.
 * Kana alone can't tell a long vowel from two separate ones (思う is not とう): `apart` names the morae
 * whose vowel is a sound of its own.
 */
import { splitMorae, toHira } from './kana'

const VOWEL = { a: 'a', i: 'i', u: 'ɯ', e: 'e', o: 'o' } as const
type V = keyof typeof VOWEL
const ROWS: Record<string, [consonant: string, kana: string, vowels?: string]> = {
  '': ['', 'あいうえお'], k: ['k', 'かきくけこ'], g: ['ɡ', 'がぎぐげご'], s: ['s', 'さ_すせそ'], z: ['z', 'ざ_ずぜぞ'], t: ['t', 'た__てと'], d: ['d', 'だ__でど'],
  n: ['n', 'な_ぬねの'], h: ['h', 'は__へほ'], b: ['b', 'ばびぶべぼ'], p: ['p', 'ぱぴぷぺぽ'], m: ['m', 'まみむめも'], r: ['ɾ', 'らりるれろ'],
}
const PLAIN: Record<string, [string, V]> = {
  し: ['ɕ', 'i'], じ: ['ʑ', 'i'], ち: ['tɕ', 'i'], ぢ: ['ʑ', 'i'], つ: ['ts', 'u'], づ: ['z', 'u'], に: ['ɲ', 'i'], ひ: ['ç', 'i'], ふ: ['ɸ', 'u'],
  や: ['j', 'a'], ゆ: ['j', 'u'], よ: ['j', 'o'], わ: ['w', 'a'], ゐ: ['', 'i'], ゑ: ['', 'e'], を: ['', 'o'], ゔ: ['b', 'u'], ゎ: ['w', 'a'],
  ぁ: ['', 'a'], ぃ: ['', 'i'], ぅ: ['', 'u'], ぇ: ['', 'e'], ぉ: ['', 'o'], ゃ: ['j', 'a'], ゅ: ['j', 'u'], ょ: ['j', 'o'], ゕ: ['k', 'a'], ゖ: ['k', 'e'],
}
for (const [c, kana] of Object.values(ROWS)) [...kana].forEach((k, i) => { if (k !== '_') PLAIN[k] = [c, 'aiueo'[i] as V] })
const SMALL: Record<string, V> = { ゃ: 'a', ゅ: 'u', ょ: 'o', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゎ: 'a' }
const PALATAL: Record<string, string> = { き: 'kʲ', ぎ: 'ɡʲ', び: 'bʲ', ぴ: 'pʲ', み: 'mʲ', り: 'ɾʲ' }

function read(kana: string): [consonant: string, vowel: V] | null {
  const k = toHira(kana), small = SMALL[k[1]]
  if (!small) return PLAIN[k[0]] ?? null
  const [c] = PLAIN[k[0]] ?? ['']
  if (PALATAL[k[0]]) return [PALATAL[k[0]], small]
  if (k[0] === 'う') return ['w', small]
  if (k[0] === 'い') return ['j', small]
  if (k[1] === 'ゅ' && /[てでふゔ]/.test(k[0])) return [c + 'ʲ', small]
  if (/[くぐ]/.test(k[0])) return [c + 'w', small]
  return [c, small]
}

const VOICELESS = /^(k|s|ɕ|t|ç|ɸ|p)/
const FRICATIVE = /^(s|ɕ|ç|ɸ|h)/
/** ん before a sound: the tongue or the lips are already where that sound needs them. */
function nasal(next: string): string {
  if (/^[pbm]/.test(next)) return 'm'
  if (/^(tɕ|dʑ|ɲ|ʑ)/.test(next)) return 'ɲ'
  if (/^(ts|dz|z|[tdnɾ])/.test(next)) return 'n'
  if (/^[kɡ]/.test(next)) return 'ŋ'
  // before vowels, や, わ and hissing sounds the tongue touches nothing
  return 'ɰ̃'
}

/** The IPA of each mora; put together they are the IPA of the whole. */
export function ipaOf(morae: string[], apart: number[] = []): string[] {
  const kana = morae.map(toHira), parts = kana.map((k) => (/^[んっー]$/.test(k) ? null : read(k)))
  const onset = (i: number): string => {
    const p = parts[i]
    if (!p) return ''
    // ず and じ start with a stop unless the voice runs straight into them
    const stop = i === 0 || kana[i - 1] === 'ん' || kana[i - 1] === 'っ'
    return stop && p[0] === 'z' ? 'dz' : stop && p[0] === 'ʑ' ? 'dʑ' : p[0]
  }
  const out: string[] = []
  let vowel: V | null = null, whispered = false
  kana.forEach((k, i) => {
    const p = parts[i], next = i + 1 < kana.length ? kana[i + 1] : ''
    const after = next === 'っ' ? onset(i + 2) : onset(i + 1)
    if (k === 'ん') { out.push(i + 1 < kana.length ? nasal(next === 'っ' ? '' : onset(i + 1)) : 'ɴ'); vowel = null; whispered = false; return }
    if (k === 'っ') {
      const c = onset(i + 1)
      // the closure of the next sound, held for a beat: っち is t + tɕ
      out.push(c ? /^(ɕ|dʑ|tɕ|ts|dz)/.exec(c)?.[0].replace(/^(tɕ|ts)$/, 't').replace(/^(dʑ|dz)$/, 'd') ?? c[0] : 'ʔ')
      return
    }
    if (k === 'ー') { out.push(vowel ? 'ː' : ''); whispered = false; return }
    if (!p) { out.push(''); vowel = null; whispered = false; return }
    const c = onset(i), v = p[1]
    if (!c && !apart.includes(i) && vowel && (v === vowel || (v === 'u' && vowel === 'o') || (v === 'i' && vowel === 'e')) && out[i - 1] !== 'ː') { out.push('ː'); whispered = false; return }
    const polite = i === kana.length - 1 && k === 'す' && /[でま]/.test(kana[i - 1] ?? '')
    const quiet = (v === 'i' || v === 'u') && VOICELESS.test(c) && !whispered && next !== 'ー' && (polite || (VOICELESS.test(after) && !(FRICATIVE.test(c) && FRICATIVE.test(after))))
    out.push(c + VOWEL[v] + (quiet ? '\u0325' : ''))
    vowel = v; whispered = quiet
  })
  return out
}
/** Without brackets: `toIpa(['と', 'う', 'きょ', 'う'])` is `toːkʲoː`. */
export const toIpa = (morae: string[] | string, apart?: number[]): string => ipaOf(typeof morae === 'string' ? splitMorae(morae) : morae, apart).join('')
