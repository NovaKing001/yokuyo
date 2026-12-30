import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { findPicture } from '@shared/pictures'
import type { PictureOrigin, WordPicture } from '@shared/types'
import { UserError } from './errors'
import { readJson, writeJson } from './store'

const FILE = /^[0-9a-f-]{36}\.(jpg|png)$/
const MOST = 5e6
const short = (v: unknown, most: number): string => (typeof v === 'string' ? v.normalize('NFKC').trim().slice(0, most) : '')
const origin = (v: unknown): PictureOrigin | undefined => {
  const o = v as PictureOrigin | null | undefined
  const out = Object.fromEntries((['title', 'by', 'license', 'url'] as const).flatMap((k) => { const s = short(o?.[k], k === 'url' ? 2000 : 300); return s ? [[k, s]] : [] })) as PictureOrigin
  return Object.keys(out).length ? out : undefined
}

/** One picture for each word that the learner gave one. The page has made them small JPEG files before they come here, or PNG files where something shows through. */
export class Pictures {
  private all: WordPicture[] = []
  private readonly listFile: string
  constructor(private readonly dir: string, private readonly changed: (all: WordPicture[]) => void) { this.listFile = join(dir, 'pictures.json') }

  async load(): Promise<void> {
    const saved = await readJson<{ pictures?: Partial<WordPicture>[] }>(this.listFile)
    if (!Array.isArray(saved?.pictures)) return // without a list no file is touched
    this.all = saved.pictures.flatMap((p) => (typeof p?.word === 'string' && p.word && typeof p.kana === 'string' && FILE.test(p.file ?? '') ? [{ word: p.word, kana: p.kana, file: p.file!, ...(origin(p.from) ? { from: origin(p.from) } : {}) }] : []))
    // What was replaced or removed stays until the next start, for Undo.
    const used = new Set(this.all.map((p) => p.file))
    for (const f of await readdir(this.dir).catch(() => [] as string[])) if (FILE.test(f) && !used.has(f)) await rm(join(this.dir, f), { force: true }).catch(() => undefined)
  }
  list = (): WordPicture[] => this.all
  path = (file: string): string | undefined => (FILE.test(file) ? join(this.dir, file) : undefined)
  pathFor(word: string, kana: string): string | undefined {
    const p = findPicture(this.all, short(word, 100), short(kana, 100))
    const path = p && this.path(p.file)
    return path && existsSync(path) ? path : undefined
  }

  private async put(next: WordPicture[]): Promise<void> {
    await writeJson(this.listFile, { version: 1, pictures: next })
    this.all = next
    this.changed(next)
  }
  private without = (word: string, kana: string): WordPicture[] => { const had = findPicture(this.all, word, kana); return this.all.filter((p) => p !== had) }

  async save(word: string, kana: string, jpeg: ArrayBuffer, from?: PictureOrigin): Promise<WordPicture> {
    const [w, k] = [short(word, 100), short(kana, 100)]
    if (!w) throw new UserError('There is no word to give a picture.')
    const bytes = new Uint8Array(jpeg)
    const ext = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : null
    if (bytes.length > MOST || !ext) throw new UserError('This isn’t a picture Yokuyo can use.')
    const made: WordPicture = { word: w, kana: k, file: `${randomUUID()}.${ext}`, ...(origin(from) ? { from: origin(from) } : {}) }
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, made.file), bytes)
    await this.put([...this.without(w, k), made])
    return made
  }
  remove = (word: string, kana: string): Promise<void> => this.put(this.without(short(word, 100), short(kana, 100)))
  /** Puts back one that was replaced or removed since Yokuyo was started. */
  async restore(p: WordPicture): Promise<void> {
    const path = this.path(String(p?.file))
    const [w, k] = [short(p?.word, 100), short(p?.kana, 100)]
    if (!w || !path || !existsSync(path)) throw new UserError('This can’t be undone anymore.')
    await this.put([...this.without(w, k), { word: w, kana: k, file: p.file, ...(origin(p.from) ? { from: origin(p.from) } : {}) }])
  }
}
