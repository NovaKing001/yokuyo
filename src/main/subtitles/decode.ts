/** Subtitle files come in every encoding Japanese software ever used. */
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length

function tryDecode(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Real Japanese has kana; the wrong legacy decoder yields half-width katakana, rare kanji and symbols. */
function japaneseScore(s: string): number {
  const body = count(s, /[^\x00-\x7f]/g) || 1
  return (count(s, /[ぁ-んァ-ヶー。、！？「」…]/g) + 0.3 * count(s, /[一-龯々]/g) - 2 * count(s, /[\uff61-\uff9f\ue000-\uf8ff\u0080-\u009f]/g)) / body
}

export function decodeText(bytes: Uint8Array): string {
  const [a, b, c] = bytes
  if (a === 0xef && b === 0xbb && c === 0xbf) return new TextDecoder('utf-8').decode(bytes)
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes)

  // UTF-16 without a mark: timestamps are ASCII, so every other byte of them is zero
  const head = bytes.subarray(0, 4096)
  let even = 0
  let odd = 0
  head.forEach((v, i) => {
    if (v === 0) i % 2 ? odd++ : even++
  })
  if (odd > head.length / 10 && odd > even * 4) return new TextDecoder('utf-16le').decode(bytes)
  if (even > head.length / 10 && even > odd * 4) return new TextDecoder('utf-16be').decode(bytes)

  // ISO-2022-JP is pure ASCII bytes with escape sequences
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] === 0x1b && bytes[i + 1] === 0x24 && (bytes[i + 2] === 0x42 || bytes[i + 2] === 0x40)) {
      return new TextDecoder('iso-2022-jp').decode(bytes)
    }
  }
  const utf8 = tryDecode(bytes, 'utf-8')
  if (utf8 !== null) return utf8

  const legacy = ['shift_jis', 'euc-jp']
    .map((e) => ({ s: new TextDecoder(e).decode(bytes), strict: tryDecode(bytes, e) !== null }))
    .map((x) => ({ s: x.s, score: japaneseScore(x.s) + (x.strict ? 0.2 : 0) - (10 * count(x.s, /\ufffd/g)) / Math.max(1, x.s.length) }))
    .sort((x, y) => y.score - x.score)[0]
  if (legacy.score > 0.15) return legacy.s
  // a UTF-8 file with a few damaged bytes, or a European single-byte file
  const loose = new TextDecoder('utf-8').decode(bytes)
  return count(loose, /\ufffd/g) * 50 < loose.length ? loose : new TextDecoder('windows-1252').decode(bytes)
}
