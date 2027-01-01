import { open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { run } from '../proc'

/** One face in a font file, with its names in small letters. */
interface Face { /** family, and the family with all its weights */ family: string[]; /** full name and PostScript name */ full: string[]; /** regular, bold … */ style: string[] }
const KINDS: Record<number, keyof Face> = { 1: 'family', 16: 'family', 4: 'full', 6: 'full', 2: 'style', 17: 'style' }

/** Reads TrueType, OpenType and collections of them, through `read` so that a big file needn't be read whole. */
async function readFaces(read: (at: number, length: number) => Promise<Uint8Array>): Promise<Face[]> {
  const view = async (at: number, length: number): Promise<DataView> => { const b = await read(at, length); return new DataView(b.buffer, b.byteOffset, b.byteLength) }
  const faces: Face[] = []
  try {
    const head = await view(0, 12)
    const collection = head.getUint32(0) === 0x74746366 // 'ttcf'
    const list = collection ? await view(12, Math.min(64, head.getUint32(8)) * 4) : null
    const starts = list ? Array.from({ length: list.byteLength / 4 }, (_, i) => list.getUint32(i * 4)) : [0]
    for (const at of starts) {
      const top = await view(at, 12)
      if (![0x00010000, 0x4f54544f, 0x74727565].includes(top.getUint32(0))) continue
      const tables = await view(at + 12, top.getUint16(4) * 16)
      for (let i = 0; i + 16 <= tables.byteLength; i += 16) {
        if (tables.getUint32(i) !== 0x6e616d65) continue // 'name'
        const v = await view(tables.getUint32(i + 8), tables.getUint32(i + 12))
        const text = v.getUint16(4)
        const face: Face = { family: [], full: [], style: [] }
        for (let n = 0; n < v.getUint16(2); n++) {
          const r = 6 + n * 12
          const kind = KINDS[v.getUint16(r + 6)]
          if (!kind) continue
          const part = new Uint8Array(v.buffer, v.byteOffset + text + v.getUint16(r + 10), v.getUint16(r + 8))
          const name = (v.getUint16(r) === 1 ? new TextDecoder('latin1').decode(part) : new TextDecoder('utf-16be').decode(part)).trim().toLowerCase()
          if (name && !face[kind].includes(name)) face[kind].push(name)
        }
        faces.push(face)
      }
    }
  } catch {
    // cut off, or something else
  }
  return faces
}

/** The names a font answers to, in small letters; none when this isn't a font. */
export async function fontNames(bytes: Uint8Array): Promise<string[]> {
  const faces = await readFaces(async (at, length) => bytes.subarray(at, at + length))
  return [...new Set(faces.flatMap((f) => [...f.family, ...f.full]))]
}

export interface SystemFont { family: string; path: string; /** it is the one that was asked for, not a stand-in */ exact: boolean }

/** Where Windows and macOS keep their fonts. Linux has fontconfig, which knows better. */
export function fontFolders(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') return [join(env.SystemRoot ?? 'C:\\Windows', 'Fonts'), ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'Microsoft/Windows/Fonts')] : [])]
  if (platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', join(homedir(), 'Library/Fonts')]
  return []
}

interface Installed { path: string; face: Face }

/** Every font in these folders and the ones inside them. */
export async function installedFonts(folders: string[]): Promise<Installed[]> {
  const out: Installed[] = []
  for (const dir of folders) {
    const files = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])
    for (const f of files) {
      if (f.isDirectory() || !['.ttf', '.otf', '.ttc', '.otc'].includes(extname(f.name).toLowerCase())) continue
      const path = join(f.parentPath, f.name)
      const file = await open(path, 'r').catch(() => null)
      if (!file) continue
      try {
        const faces = await readFaces(async (at, length) => { if (length > 4e6) throw new Error('not a font'); const { buffer, bytesRead } = await file.read(new Uint8Array(length), 0, length, at); return buffer.subarray(0, bytesRead) })
        out.push(...faces.map((face) => ({ path, face })))
      } finally {
        await file.close()
      }
    }
  }
  return out
}

/** The face that fits a name best, or none: a font that only looks similar comes with the app. */
export function pickFont(fonts: Installed[], name: string, bold: boolean): SystemFont | null {
  const wanted = name.toLowerCase()
  const family = fonts.filter((f) => f.face.family.includes(wanted))
  const style = (...names: string[]): Installed | undefined => family.find((f) => f.face.style.some((s) => names.includes(s)))
  const found = (bold ? style('bold') : undefined) ?? fonts.find((f) => f.face.full.includes(wanted)) ?? style('regular', 'normal', 'book', 'w3', 'roman') ?? family[0]
  return found ? { family: name, path: found.path, exact: true } : null
}

let installed: Promise<Installed[]> | undefined

/** What the desktop has for a name. */
export async function systemFont(name: string, bold: boolean): Promise<SystemFont | null> {
  const folders = fontFolders()
  // looked through once, the first time a video asks for a font it doesn't bring
  if (folders.length) return pickFont(await (installed ??= installedFonts(folders)), name, bold)
  // the way video players ask; without fontconfig, nothing
  // these mean something in a pattern
  const pattern = name.replace(/[\\\-:,=]/g, '\\$&') + (bold ? ':bold' : '')
  const res = await run('fc-match', ['-f', '%{family}\\n%{fullname}\\n%{postscriptname}\\n%{file}', pattern], { timeoutMs: 5000 }).catch(() => null)
  const [family, full, ps, path] = res?.code === 0 ? res.stdout.split('\n') : []
  if (!family || !path) return null
  const all = [family, full, ps].flatMap((s) => s.split(',')).map((s) => s.trim().toLowerCase())
  return { family: family.split(',')[0].trim(), path, exact: all.includes(name.toLowerCase()) }
}
