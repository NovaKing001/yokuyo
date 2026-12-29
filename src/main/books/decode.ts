/** Reads texts and web pages in any of the encodings that Japanese files come in. */
export const ENCODINGS = ['utf-8', 'shift_jis', 'euc-jp', 'iso-2022-jp', 'utf-16le', 'utf-16be', 'windows-1252'] as const

const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length
const strictly = (bytes: Uint8Array, encoding: string): string | null => {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Real Japanese has kana; a wrong decoder yields half-width katakana, rare kanji and symbols. */
function japanese(s: string): number {
  const part = s.length > 60_000 ? s.slice(0, 30_000) + s.slice(-30_000) : s
  const body = count(part, /[^\x00-\x7f]/g) || 1
  return (count(part, /[ぁ-んァ-ヶー。、！？「」…\u3000]/g) + 0.3 * count(part, /[一-龯々]/g) - 2 * count(part, /[\uff61-\uff9f\ue000-\uf8ff\u0080-\u009f]/g) - 5 * count(part, /\ufffd/g)) / body
}

/** What an HTML or XML file says about itself. Only ASCII matters there, so any single-byte decoder will do. */
function declared(bytes: Uint8Array): string | null {
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096))
  const name = /^\s*<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1] ?? /<meta[^>]*?charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1]
  if (!name) return null
  try {
    const { encoding } = new TextDecoder(name)
    // The declaration was found in single bytes, so it can't be UTF-16.
    return encoding.startsWith('utf-16') ? 'utf-8' : encoding
  } catch {
    return null
  }
}

function utf16(bytes: Uint8Array): string | null {
  const head = bytes.subarray(0, 8192)
  if (head.length < 4 || bytes.length % 2) return null
  // The high byte is 0 for Latin letters and 0x30 for kana, always on the same side.
  const high = [0, 0]
  head.forEach((v, i) => { if (v === 0 || v === 0x30) high[i % 2]++ })
  const half = head.length / 2
  if (high[1] > half * 0.4 && high[1] > high[0] * 3) return 'utf-16le'
  if (high[0] > half * 0.4 && high[0] > high[1] * 3) return 'utf-16be'
  return null
}

/** `markup`: the file may name its encoding itself. */
export function decode(bytes: Uint8Array, markup: boolean): { text: string; encoding: string } {
  const as = (encoding: string): { text: string; encoding: string } => ({ text: new TextDecoder(encoding).decode(bytes), encoding })
  const [a, b, c] = bytes
  if (a === 0xef && b === 0xbb && c === 0xbf) return as('utf-8')
  if (a === 0xff && b === 0xfe) return as('utf-16le')
  if (a === 0xfe && b === 0xff) return as('utf-16be')
  const own = markup ? declared(bytes) : null
  if (own) {
    const text = strictly(bytes, own)
    if (text !== null) return { text, encoding: own }
  }
  const wide = utf16(bytes)
  if (wide) return as(wide)
  if (Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).indexOf('\x1b$B', 0, 'latin1') >= 0) return as('iso-2022-jp')
  const utf8 = strictly(bytes, 'utf-8')
  if (utf8 !== null) return { text: utf8, encoding: 'utf-8' }
  const [best] = ['shift_jis', 'euc-jp', 'utf-8'].map((e) => { const r = as(e); return { ...r, score: japanese(r.text) } }).sort((x, y) => y.score - x.score)
  if (best.score > 0.15) return { text: best.text, encoding: best.encoding }
  return as(own ?? 'windows-1252')
}
