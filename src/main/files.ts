import { readdir, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type { FolderEntry, MediaKind } from '@shared/types'
import { SUBTITLE_EXTENSIONS, langFromFilename } from './subtitles'

export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ts', 'm2ts', 'mts', 'wmv', 'flv', 'mpg', 'mpeg', 'ogv', '3gp', 'vob', 'divx']
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'm4b', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav', 'wma', 'aif', 'aiff', 'mka', 'ac3', 'ape', 'wv']

const ext = (name: string): string => extname(name).slice(1).toLowerCase()
export const mediaKind = (name: string): MediaKind | undefined => (VIDEO_EXTENSIONS.includes(ext(name)) ? 'video' : AUDIO_EXTENSIONS.includes(ext(name)) ? 'audio' : undefined)

const SUB_DIRS = /^(subs?|subtitles?|字幕)$/i

/** Subtitle files that belong to a media file, from names in its folder: name.srt, name.ja.srt, name.ja-JP.vtt … */
export function matchSidecars(media: string, names: string[]): string[] {
  const stem = basename(media, extname(media)).toLowerCase()
  const rank = (n: string): number => {
    const lang = langFromFilename(basename(n, extname(n)), stem)
    return lang?.startsWith('ja') ? 0 : lang?.startsWith('en') ? 2 : 1
  }
  return names
    .filter((n) => SUBTITLE_EXTENSIONS.includes(ext(n)))
    .filter((n) => {
      const s = basename(n, extname(n)).toLowerCase()
      return s === stem || s.startsWith(`${stem}.`) || s.startsWith(`${stem}_`) || s.startsWith(`${stem} [`) || s.startsWith(`${stem} (`)
    })
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export async function findSidecars(media: string): Promise<string[]> {
  const dir = dirname(resolve(media))
  const here = await readdir(dir, { withFileTypes: true }).catch((): Dirent[] => [])
  const found = matchSidecars(media, here.filter((d) => !d.isDirectory()).map((d) => d.name)).map((n) => join(dir, n))
  for (const d of here) {
    if (!d.isDirectory() || !SUB_DIRS.test(d.name)) continue
    found.push(...matchSidecars(media, await readdir(join(dir, d.name)).catch(() => [])).map((n) => join(dir, d.name, n)))
  }
  return found
}

const natural = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' })
const MAX_FILES = 5000

/** Every media file below a folder, a few levels deep. */
export async function scanFolder(root: string, mediaIdOf: (path: string) => string | undefined): Promise<FolderEntry[]> {
  const out: FolderEntry[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = depth === 0 ? await readdir(dir, { withFileTypes: true }) : await readdir(dir, { withFileTypes: true }).catch((): Dirent[] => [])
    const visible = entries.filter((e) => !e.name.startsWith('.')).sort((a, b) => natural.compare(a.name, b.name))
    const subsBelow = await Promise.all(
      visible.filter((e) => e.isDirectory() && SUB_DIRS.test(e.name)).map(async (e) => ({ dir: join(dir, e.name), names: await readdir(join(dir, e.name)).catch((): string[] => []) })),
    )
    const names = visible.map((e) => e.name)
    for (const e of visible) {
      if (out.length >= MAX_FILES) return
      const kind = mediaKind(e.name)
      if (!kind || e.isDirectory()) continue
      const path = join(dir, e.name)
      const s = await stat(path).catch(() => null) // follows links
      if (!s?.isFile() || s.size === 0) continue
      const sidecarSubtitles = [
        ...matchSidecars(e.name, names).map((n) => join(dir, n)),
        ...subsBelow.flatMap((d) => matchSidecars(e.name, d.names).map((n) => join(d.dir, n))),
      ]
      const mediaId = mediaIdOf(path)
      out.push({ path, name: e.name, kind, sizeBytes: s.size, sidecarSubtitles, ...(mediaId ? { mediaId } : {}) })
    }
    if (depth < 4) for (const e of visible) if (e.isDirectory()) await walk(join(dir, e.name), depth + 1)
  }
  await walk(resolve(root), 0)
  return out
}
