import { run } from '../proc'

/** The names a font answers to, in small letters; none when this isn't a font. Reads TrueType, OpenType and collections of them. */
export function fontNames(bytes: Uint8Array): string[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names = new Set<string>()
  try {
    const collection = v.getUint32(0) === 0x74746366 // 'ttcf'
    const starts = collection ? Array.from({ length: Math.min(64, v.getUint32(8)) }, (_, i) => v.getUint32(12 + i * 4)) : [0]
    for (const at of starts) {
      if (![0x00010000, 0x4f54544f, 0x74727565].includes(v.getUint32(at))) continue
      for (let i = 0; i < v.getUint16(at + 4); i++) {
        const entry = at + 12 + i * 16
        if (v.getUint32(entry) !== 0x6e616d65) continue // 'name'
        const table = v.getUint32(entry + 8)
        const text = table + v.getUint16(table + 4)
        for (let n = 0; n < v.getUint16(table + 2); n++) {
          const r = table + 6 + n * 12
          // family, full name, PostScript name, and the family with all its weights
          if (![1, 4, 6, 16].includes(v.getUint16(r + 6))) continue
          const from = bytes.byteOffset + text + v.getUint16(r + 10)
          const part = new Uint8Array(bytes.buffer, from, v.getUint16(r + 8))
          const name = v.getUint16(r) === 1 ? new TextDecoder('latin1').decode(part) : new TextDecoder('utf-16be').decode(part)
          if (name.trim()) names.add(name.trim().toLowerCase())
        }
      }
    }
  } catch {
    // cut off, or something else
  }
  return [...names]
}

export interface SystemFont { family: string; path: string; /** it is the one that was asked for, not a stand-in */ exact: boolean }

/** What the desktop has for a name, asked the way video players ask. Without fontconfig, nothing. */
export async function systemFont(name: string, bold: boolean): Promise<SystemFont | null> {
  // these mean something in a pattern
  const pattern = name.replace(/[\\\-:,=]/g, '\\$&') + (bold ? ':bold' : '')
  const res = await run('fc-match', ['-f', '%{family}\\n%{fullname}\\n%{postscriptname}\\n%{file}', pattern], { timeoutMs: 5000 }).catch(() => null)
  const [family, full, ps, path] = res?.code === 0 ? res.stdout.split('\n') : []
  if (!family || !path) return null
  const all = [family, full, ps].flatMap((s) => s.split(',')).map((s) => s.trim().toLowerCase())
  return { family: family.split(',')[0].trim(), path, exact: all.includes(name.toLowerCase()) }
}
