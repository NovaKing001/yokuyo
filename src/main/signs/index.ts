import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { DrawnSigns, SignTrack, SignsWanted } from '@shared/types'
import { UserError } from '../errors'
import { findSidecars } from '../files'
import type { Jellyfin } from '../jellyfin'
import type { Library } from '../library'
import type { Ffmpeg } from '../media/ffmpeg'
import { readJson, writeJson } from '../store'
import { decodeText, readSubtitles } from '../subtitles'
import { fontNames, systemFont, type SystemFont } from './fonts'
import { countSigns, drawnScript, fontsUsed, packedFonts } from './script'

/** What the folder of an item knows about the fonts of its video. */
interface Looked { version: 1; fonts: { file: string; names: string[] }[] }
const FILE = 'signs.json'
const FONT = /\.(ttf|otf|ttc|otc)$/i
const MAX_SYSTEM = 40e6
const MAX_FONTS = 160e6

/** Signs and songs of .ass files, for drawing them over the video as the file has them. */
export class Signs {
  private looking = new Map<string, Promise<Looked>>()
  /** the only font files the page can ask for, by a name made here */
  private known = new Map<string, string>()
  private system = new Map<string, Promise<SystemFont | null>>()
  private counts = new Map<string, { signs: number; songs: number }>()

  constructor(private readonly o: { library: Library; ffmpeg: Ffmpeg; jellyfin: Pick<Jellyfin, 'styled'> }) {}

  font = (id: string): string | undefined => this.known.get(id)

  /** The subtitles of an item that draw something. The first time, the video is looked through for its fonts. */
  async list(mediaId: string): Promise<SignTrack[]> {
    const { library } = this.o
    const styled = async (): Promise<SignTrack[]> => {
      const out: SignTrack[] = []
      for (const t of library.get(mediaId)?.subtitles ?? []) {
        const key = `${mediaId}/${t.id}`
        let n = this.counts.get(key)
        if (!n) {
          const text = await library.styled(mediaId, t.id)
          if (text === null) continue
          this.counts.set(key, (n = countSigns(text)))
        }
        if (n.signs || n.songs) out.push({ trackId: t.id, ...n })
      }
      return out
    }
    await this.look(mediaId)
    return styled()
  }

  async draw(mediaId: string, trackId: string, want: SignsWanted): Promise<DrawnSigns> {
    const { library } = this.o
    const text = await library.styled(mediaId, trackId)
    if (text === null) throw new UserError('These subtitles have no signs.')
    const { fonts } = await this.look(mediaId)
    const dir = library.folder(mediaId)
    const paths = new Set<string>()
    const rename = new Map<string, string>()
    for (const [key, { name, bold }] of fontsUsed(text, want)) {
      const own = fonts.filter((f) => f.names.includes(key))
      if (own.length) {
        own.forEach((f) => paths.add(join(dir, 'fonts', f.file)))
        continue
      }
      const id = `${key}|${bold}`
      let asked = this.system.get(id)
      if (!asked) this.system.set(id, (asked = systemFont(name, bold)))
      const found = await asked
      const size = found && FONT.test(found.path) ? await stat(found.path).then((s) => s.size, () => Infinity) : Infinity
      if (found && size <= MAX_SYSTEM) {
        paths.add(found.path)
        if (!found.exact) rename.set(key, found.family)
      } else rename.set(key, 'Liberation Sans') // comes with the app
    }
    let room = MAX_FONTS
    const urls: string[] = []
    for (const p of paths) {
      const size = await stat(p).then((s) => s.size, () => 0)
      if (!size || size > room) continue
      room -= size
      const id = createHash('sha256').update(p).digest('hex').slice(0, 24)
      this.known.set(id, p)
      urls.push(`media://font/${id}`)
    }
    return { ...drawnScript(text, want, rename), fonts: urls }
  }

  private look(mediaId: string): Promise<Looked> {
    let job = this.looking.get(mediaId)
    if (!job) {
      job = this.lookNow(mediaId).finally(() => this.looking.delete(mediaId))
      this.looking.set(mediaId, job)
    }
    return job
  }
  private async lookNow(mediaId: string): Promise<Looked> {
    const { library } = this.o
    const dir = library.folder(mediaId)
    const done = await readJson<Looked>(join(dir, FILE))
    if (done?.version === 1 && Array.isArray(done.fonts)) return this.withPacked(mediaId, done.fonts)
    const item = library.get(mediaId)
    // Only these come with styled subtitles of their own.
    if (!item || item.missing || (item.source.type !== 'local' && item.source.type !== 'jellyfin')) return this.withPacked(mediaId, [])
    const work = await library.workDir()
    try {
      // Subtitles that were added before 1.12 lost their look, so it is fetched again.
      const need = !library.looksKept(mediaId)
      const { texts, whole } = item.source.type === 'local' ? { texts: await this.fromFile(item.source.path, work, need), whole: true } : await this.o.jellyfin.styled(mediaId, work, need)
      for (const text of texts) await library.putStyled(mediaId, text, readSubtitles(Buffer.from(text), 'signs.ass'))
      const looked: Looked = { version: 1, fonts: await this.keepFonts(work, dir, 'video') }
      if (whole) await writeJson(join(dir, FILE), looked)
      return await this.withPacked(mediaId, looked.fonts)
    } catch (e) {
      // The server is off, or the drive is gone. Next time, maybe.
      console.warn('The fonts of a video could not be fetched', (e as Error).message)
      return this.withPacked(mediaId, [])
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  }

  /** Copies the fonts among the files of a folder. Their own names never become file names here. */
  private async keepFonts(from: string, dir: string, prefix: string): Promise<Looked['fonts']> {
    const out: Looked['fonts'] = []
    for (const name of (await readdir(from)).filter((n) => FONT.test(n)).sort()) {
      const bytes = await readFile(join(from, name))
      const names = await fontNames(bytes)
      if (!names.length) continue
      const file = `${prefix}-${out.length}${extname(name).toLowerCase()}`
      await mkdir(join(dir, 'fonts'), { recursive: true })
      await writeFile(join(dir, 'fonts', file), bytes)
      out.push({ file, names })
    }
    return out
  }

  private withPacked = async (mediaId: string, fonts: Looked['fonts']): Promise<Looked> => ({ version: 1, fonts: [...fonts, ...(await this.packed(mediaId))] })
  private unpacked = new Map<string, Looked['fonts']>()
  /** Fonts written into the subtitle files themselves. */
  private async packed(mediaId: string): Promise<Looked['fonts']> {
    const { library } = this.o
    const out: Looked['fonts'] = []
    for (const t of library.get(mediaId)?.subtitles ?? []) {
      const known = this.unpacked.get(t.id)
      if (known) {
        out.push(...known)
        continue
      }
      const text = await library.styled(mediaId, t.id)
      if (!text) continue
      const own: Looked['fonts'] = []
      for (const [i, f] of packedFonts(text).entries()) {
        const names = await fontNames(f.bytes)
        if (!names.length) continue
        const file = `${t.id}-${i}.ttf`
        const path = join(library.folder(mediaId), 'fonts', file)
        if (!(await stat(path).catch(() => null))) {
          await mkdir(join(library.folder(mediaId), 'fonts'), { recursive: true })
          await writeFile(path, f.bytes)
        }
        own.push({ file, names })
      }
      this.unpacked.set(t.id, own)
      out.push(...own)
    }
    return out
  }

  private async fromFile(path: string, work: string, need: boolean): Promise<string[]> {
    const { ffmpeg } = this.o
    const probe = await ffmpeg.probe(path)
    const fonts = probe.attachments.filter((a) => FONT.test(a.filename) || /font|ttf|otf|sfnt/i.test(`${a.codec} ${a.mime}`)).slice(0, 200)
    if (fonts.length) {
      const ext = (a: { filename: string }): string => FONT.exec(a.filename)?.[0].toLowerCase() ?? '.ttf'
      // the sound is only there because ffmpeg wants something to do
      await ffmpeg.exec([...fonts.flatMap((a) => [`-dump_attachment:${a.index}`, join(work, `${String(a.index).padStart(4, '0')}${ext(a)}`)]), '-i', path, '-map', '0:a:0', '-t', '0', '-f', 'null', '-'])
        .catch((e) => console.warn('Some fonts of the video could not be read', (e as Error).message))
    }
    if (!need) return []
    const texts: string[] = []
    const read = async (p: string): Promise<void> => {
      const s = await stat(p).catch(() => null)
      if (s && s.size > 0 && s.size < 100e6) texts.push(decodeText(await readFile(p)))
    }
    for (const p of await findSidecars(path)) if (/\.(ass|ssa)$/i.test(p)) await read(p)
    const streams = probe.subtitles.filter((s) => s.codec === 'ass' || s.codec === 'ssa').slice(0, 16)
    if (streams.length) {
      const files = streams.map((s) => join(work, `text-${s.index}.ass`))
      await ffmpeg.exec(['-i', path, ...streams.flatMap((s, i) => ['-map', `0:${s.index}`, '-c:s', 'copy', files[i]])]).catch((e) => console.warn('Some subtitles of the video could not be read', (e as Error).message))
      for (const f of files) await read(f)
    }
    return texts
  }
}
