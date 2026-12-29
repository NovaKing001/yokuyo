export interface Picture { ext: 'png' | 'jpg' | 'gif' | 'webp' | 'svg'; width: number; height: number }

function jpeg(b: Buffer): Picture | null {
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    if (marker === 0xff) { i++; continue }
    // the frame headers; C4, C8 and CC are something else
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { ext: 'jpg', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
    i += marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8) ? 2 : 2 + Math.max(2, b.readUInt16BE(i + 2))
  }
  return null
}

function webp(b: Buffer): Picture | null {
  const kind = b.toString('latin1', 12, 16)
  if (b.length < 30) return null
  if (kind === 'VP8X') return { ext: 'webp', width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
  if (kind === 'VP8 ') return { ext: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { ext: 'webp', width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 } }
  return null
}

function svg(b: Buffer): Picture | null {
  const tag = /<svg\b[^>]*>/i.exec(b.toString('utf8', 0, 16_384))?.[0]
  if (!tag) return null
  const box = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(tag)
  const size = (name: string): number => Number(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`).exec(tag)?.[1] ?? NaN)
  const width = size('width') || Number(box?.[1])
  const height = size('height') || Number(box?.[2])
  return width > 0 && height > 0 ? { ext: 'svg', width: Math.ceil(width), height: Math.ceil(height) } : { ext: 'svg', width: 300, height: 150 }
}

/** What kind of picture it really is, whatever it is called, and its size. null for anything the page can't show. */
export function readPicture(b: Buffer): Picture | null {
  let p: Picture | null = null
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) p = { ext: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  else if (b.length > 10 && b[0] === 0xff && b[1] === 0xd8) p = jpeg(b)
  else if (b.length > 10 && /^GIF8[79]a/.test(b.toString('latin1', 0, 6))) p = { ext: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
  else if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') p = webp(b)
  else p = svg(b)
  // a few bytes can claim a picture that takes all memory to draw
  return p && p.width > 0 && p.height > 0 && p.width * p.height <= 100e6 && p.width <= 30_000 && p.height <= 30_000 ? p : null
}
