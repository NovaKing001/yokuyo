import { basename, extname } from 'node:path'
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl'
import type { JimakuAdded, JimakuEntry, JimakuFile, JimakuFiles, JimakuFound, JimakuGuess, JimakuStatus, MediaItem } from '@shared/types'
import { UserError } from '../errors'
import type { Library } from '../library'
import { subtitleFrom } from '../library'
import { atomicWrite, readJson } from '../store'
import { SUBTITLE_EXTENSIONS, decodeText } from '../subtitles'
import type { Vault } from '../jellyfin'
import { JimakuClient, type Fetch, type JimakuRawEntry, type JimakuRawFile } from './client'
import { fileRank, fit, parseName, parsePath } from './name'

/** What the server a video is on knows about it. */
export interface KnownVideo { titles: string[]; season?: number; episode?: number; movie?: boolean; anilist?: number; tmdb?: string; /** the name of its file */ file?: string }
interface Saved { version: 1; locked?: string; key?: string }
interface Want extends KnownVideo { guess: JimakuGuess }

const MB = 1024 * 1024
const MAX_SUBTITLE = 20 * MB
const MAX_ZIP = 100 * MB
/** Sure enough to show the files at once, instead of asking which title it is. */
const SURE = 0.85
const LEAD = 0.08
const KEEP = 10 * 60_000

const ext = (name: string): string => extname(name).slice(1).toLowerCase()
const kindOf = (name: string): JimakuFile['kind'] => (SUBTITLE_EXTENSIONS.includes(ext(name)) ? 'subtitle' : ext(name) === 'zip' ? 'zip' : 'other')

/** Japanese subtitles for anime and Japanese dramas, from jimaku.cc. The page never sees the key. */
export class Jimaku {
  private key?: string
  private locked = false
  private readonly client: JimakuClient
  /** the last answers, so that going back and forth costs no calls */
  private answers = new Map<string, { at: number; value: Promise<unknown> }>()
  private zips?: { id: string; files: Map<string, Uint8Array> }
  private tried = new Set<string>()

  constructor(private readonly o: { file: string; version: string; fetch: Fetch; vault: Vault; library: Library; enabled: () => boolean; known: (item: MediaItem) => Promise<KnownVideo | undefined>; settled: (mediaId: string) => Promise<void> }) {
    this.client = new JimakuClient(o.fetch, o.version)
  }

  // ───────── the key ─────────
  async load(): Promise<void> {
    const saved = await readJson<Saved>(this.o.file)
    if (saved?.version !== 1) return
    try {
      this.key = saved.locked ? this.o.vault.open(saved.locked) : saved.key
      this.locked = !!saved.locked
    } catch (e) { console.warn('The Jimaku key could not be unlocked', (e as Error).message) }
  }
  status = (): JimakuStatus => (this.key ? { ready: true, locked: this.locked } : { ready: false })
  async setKey(typed: string): Promise<JimakuStatus> {
    const key = String(typed).trim()
    // Whatever else is in the clipboard shouldn't travel anywhere.
    if (!/^[\x21-\x7e]{8,512}$/.test(key)) throw new UserError("That doesn't look like an API key. Copy it from your account page on jimaku.cc.")
    await this.client.search(key, { anilist: 1 }, true)
    let kept: Omit<Saved, 'version'> = {}
    try { if (this.o.vault.available()) kept = { locked: this.o.vault.lock(key) } } catch { /* the store refused */ }
    if (!kept.locked) kept = { key }
    await atomicWrite(this.o.file, JSON.stringify({ version: 1, ...kept }), 0o600)
    this.key = key
    this.locked = !!kept.locked
    this.tried.clear()
    return this.status()
  }
  async forgetKey(): Promise<JimakuStatus> {
    await atomicWrite(this.o.file, JSON.stringify({ version: 1 }), 0o600)
    this.key = undefined
    this.locked = false
    return this.status()
  }
  private use(): string {
    if (!this.o.enabled()) throw new UserError('Jimaku is off. Turn it on in Settings, Parts of Yokuyo.')
    if (!this.key) throw new UserError('Enter your Jimaku API key in Settings first.')
    return this.key
  }
  private once<T>(id: string, ask: () => Promise<T>): Promise<T> {
    const now = Date.now()
    for (const [k, a] of this.answers) if (now - a.at > KEEP) this.answers.delete(k)
    const old = this.answers.get(id)
    if (old) return old.value as Promise<T>
    const value = ask()
    this.answers.set(id, { at: now, value })
    value.catch(() => this.answers.delete(id))
    return value
  }

  // ───────── finding the title ─────────
  private item(mediaId: string): MediaItem {
    const item = this.o.library.get(mediaId)
    if (!item) throw new UserError('This item is no longer in the library.')
    return item
  }
  private async want(mediaId: string): Promise<Want> {
    const item = this.item(mediaId)
    const own = item.source.type === 'local' ? parsePath(item.source.path) : parseName(item.title)
    const known = await this.once(`known ${mediaId}`, () => this.o.known(item)).catch(() => undefined)
    if (known?.titles.length) return { ...known, guess: { query: known.titles[0], ...(known.episode !== undefined ? { episode: known.episode } : {}) } }
    // a title that was typed by hand says more than the file
    const renamed = item.source.type === 'local' && item.title !== basename(item.source.path, extname(item.source.path)) ? parseName(item.title) : undefined
    const name = renamed?.title ? { ...own, ...renamed } : own
    return { titles: [name.title].filter(Boolean), season: name.season, episode: name.episode, file: item.source.type === 'local' ? basename(item.source.path) : item.title, guess: { query: name.title, ...(name.episode !== undefined ? { episode: name.episode } : {}) } }
  }
  private byName(key: string, query: string): Promise<JimakuRawEntry[]> {
    return this.once(`search ${query}`, async () => (await Promise.all([true, false].map((anime) => this.client.search(key, { query }, anime)))).flat())
  }
  /** Looks for the video itself, or for what was typed. */
  async find(mediaId: string, typed?: string): Promise<JimakuFound> {
    const key = this.use()
    const want = await this.want(mediaId)
    const query = typeof typed === 'string' ? typed.trim().slice(0, 200) : undefined
    const found = new Map<number, { entry: JimakuRawEntry; score: number }>()
    const put = (list: JimakuRawEntry[], w: { titles: string[]; season?: number }, least = 0): void => {
      for (const entry of list) {
        const score = Math.max(least, fit(w, [entry.name, entry.japanese_name ?? '', entry.english_name ?? ''].filter(Boolean)))
        if (score > (found.get(entry.id)?.score ?? -1)) found.set(entry.id, { entry, score })
      }
    }
    if (query === undefined) {
      // The number of a series is that of its first season, so for others it is only a hint.
      const first = (want.season ?? 1) <= 1
      if (want.anilist) put(await this.once(`anilist ${want.anilist}`, () => this.client.search(key, { anilist: want.anilist }, true)), want, first ? 2 : 0)
      if (want.tmdb && !found.size) put(await this.once(`tmdb ${want.tmdb}`, async () => (await Promise.all([false, true].map((anime) => this.client.search(key, { tmdb: want.tmdb }, anime)))).flat()), want, first ? 2 : 0)
    }
    const best = (): number => Math.max(0, ...[...found.values()].map((f) => f.score))
    const titles = query === undefined ? want.titles : [query]
    const asWanted = query === undefined ? want : { titles, season: parseName(query).season }
    // At most three names, so that the calls of a minute last for a few videos.
    for (const t of queries(titles).slice(0, 3)) {
      if (best() >= SURE) break
      put(await this.byName(key, t), asWanted)
    }
    const all = [...found.values()].sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
    const sure = all.length > 0 && all[0].score >= SURE && (all[0].score >= 2 || all.length < 2 || all[0].score - all[1].score >= LEAD)
    return { guess: query === undefined ? want.guess : { ...want.guess, query }, entries: all.slice(0, 40).map(({ entry }) => entryOf(entry)), ...(sure ? { sure: all[0].entry.id } : {}) }
  }

  // ───────── its files ─────────
  private raw = (key: string, entry: number, episode?: number): Promise<JimakuRawFile[]> => this.once(`files ${entry} ${episode ?? ''}`, () => this.client.files(key, entry, episode))
  async files(mediaId: string, entryId: number, episode?: number): Promise<JimakuFiles> {
    const key = this.use()
    if (!Number.isInteger(entryId) || entryId < 0) throw new UserError('Jimaku no longer has this title.')
    const no = Number.isInteger(episode) && episode! >= 0 && episode! < 10_000 ? episode : undefined
    const [all, want] = await Promise.all([this.raw(key, entryId), this.want(mediaId)])
    let fits = new Set<string>()
    if (no !== undefined) {
      fits = new Set(all.filter((f) => parseName(f.name).episode === no).map((f) => f.name))
      // Files may count on from the season before; Jimaku knows how the numbers belong together.
      if (!fits.size && all.length > 1) fits = new Set((await this.raw(key, entryId, no)).map((f) => f.name))
    }
    return this.sorted(all.map((f) => ({ name: f.name, size: f.size, changed: Date.parse(f.last_modified ?? '') || 0, fits: no === undefined || fits.has(f.name) })), want)
  }
  private sorted(all: Omit<JimakuFile, 'kind'>[], want: Want): JimakuFiles {
    const video = want.file ?? ''
    const files = all.map((f) => ({ ...f, kind: kindOf(f.name) }))
      .sort((a, b) => Number(b.fits) - Number(a.fits) || Number(a.kind === 'other') - Number(b.kind === 'other') || fileRank(b.name, video) - fileRank(a.name, video) || a.name.localeCompare(b.name, 'ja', { numeric: true }))
    return { files, fitting: files.filter((f) => f.fits).length }
  }

  /** Adds a file to the video and shows its lines. Of an archive with several files, it asks which one. */
  async add(mediaId: string, o: { entry: number; name: string; /** a file inside the archive */ inside?: string; episode?: number }): Promise<JimakuAdded> {
    const key = this.use()
    const file = (await this.raw(key, o.entry)).find((f) => f.name === o.name)
    if (!file) throw new UserError('Jimaku no longer has this file.')
    const kind = kindOf(file.name)
    if (kind === 'other') throw new UserError(`Yokuyo can't open .${ext(file.name)} files. Choose an .srt, .ass, .vtt or .zip file.`)
    if (kind === 'subtitle') return this.put(mediaId, file.name, await this.client.download(file, MAX_SUBTITLE))
    const id = `${o.entry}/${file.name}`
    if (this.zips?.id !== id) this.zips = { id, files: await unzip(await this.client.download(file, MAX_ZIP)) }
    const { files } = this.zips
    if (!files.size) throw new UserError('There are no subtitles in this archive that Yokuyo can read.')
    if (o.inside !== undefined) {
      const bytes = files.get(o.inside)
      if (!bytes) throw new UserError('Jimaku no longer has this file.')
      return this.put(mediaId, o.inside, bytes)
    }
    const all = this.sorted([...files].map(([name, bytes]) => ({ name, size: bytes.length, changed: 0, fits: o.episode === undefined || parseName(basename(name)).episode === o.episode })), await this.want(mediaId))
    const [only] = files.size === 1 || all.fitting === 1 ? all.files : []
    return only ? this.put(mediaId, only.name, files.get(only.name)!) : { inside: all }
  }
  private async put(mediaId: string, name: string, bytes: Uint8Array): Promise<JimakuAdded> {
    const { library } = this.o
    const sub = subtitleFrom(bytes, basename(name))
    const item = await library.addTracks(mediaId, [{ ...sub, origin: 'jimaku', label: sub.lang === 'ja' ? 'Japanese (Jimaku)' : sub.label }])
    const { id: trackId } = item.subtitles.at(-1)!
    // Lines after the end of the video: made for another cut, or for another episode.
    const late = item.durationSec > 0 && sub.cues.at(-1)!.start > item.durationSec + 20
    this.zips = undefined
    return { item: sub.lang === 'ja' ? await library.update(mediaId, { activeSubtitleId: trackId }) : item, trackId, name: basename(name), lang: sub.lang, ...(late ? { late } : {}) }
  }

  /** For a video without Japanese subtitles, once after each start of the app. Nothing is added when there is any doubt. */
  async auto(mediaId: string): Promise<JimakuAdded | null> {
    if (!this.o.enabled() || !this.key || this.tried.has(mediaId)) return null
    this.tried.add(mediaId)
    await this.o.settled(mediaId) // the server may still be sending the video's own
    const item = this.o.library.get(mediaId)
    if (!item || item.kind !== 'video' || (item.source.type !== 'local' && item.source.type !== 'jellyfin') || hasJapanese(item)) return null
    const found = await this.find(mediaId)
    if (found.sure === undefined) return null
    const movie = found.entries.find((e) => e.id === found.sure)?.movie
    const { episode } = found.guess
    if (episode === undefined && !movie) return null
    const { files, fitting } = await this.files(mediaId, found.sure, movie ? undefined : episode)
    const [first] = files
    if (!fitting || !first || first.kind === 'other') return null
    if (hasJapanese(this.item(mediaId))) return null
    const done = await this.add(mediaId, { entry: found.sure, name: first.name, episode: movie ? undefined : episode })
    return 'item' in done ? done : null
  }
}

const hasJapanese = (item: MediaItem): boolean => item.subtitles.some((t) => t.lang.startsWith('ja'))
const entryOf = (e: JimakuRawEntry): JimakuEntry => ({
  id: e.id, name: e.japanese_name || e.name, ...(e.japanese_name && e.japanese_name !== e.name ? { romaji: e.name } : {}), ...(e.english_name && e.english_name !== e.name ? { english: e.english_name } : {}),
  anime: !!e.flags?.anime, movie: !!e.flags?.movie,
})

/** What to search for, one after the other: all names, then the beginnings of long ones. Jimaku wants every letter of it in its own title. */
export function queries(titles: string[]): string[] {
  const whole = titles.map((t) => t.normalize('NFKC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
  const short = titles.flatMap((t) => { const [head] = t.normalize('NFKC').split(/\s*[:~〜～]\s*|\s+-\s+/); const words = head.trim().split(/\s+/); return [head, words.length > 3 ? words.slice(0, 3).join(' ') : ''] })
    .map((t) => t.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
  const wanted = (t: string): boolean => t.replace(/\s/g, '').length > 1
  // the first title in full, then its beginning, then the other titles
  return [...new Set([whole[0] ?? '', short[0] ?? '', ...whole.slice(1), ...short.slice(1)].filter(wanted))]
}

/** The subtitles in an archive, by their path in it. */
async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>()
  let zip: ZipFile | undefined
  try {
    // Names may be in the encoding of a Japanese Windows, so they are decoded here.
    zip = await fromBufferPromise(Buffer.from(bytes), { lazyEntries: true, decodeStrings: false })
    let total = 0
    for await (const entry of zip.eachEntry()) {
      const raw = entry.fileName as unknown as Buffer | string
      const name = typeof raw === 'string' ? raw : decodeText(raw)
      if (kindOf(name) !== 'subtitle' || /(^|\/)(__MACOSX|\._)/.test(name) || entry.isEncrypted() || entry.uncompressedSize > MAX_SUBTITLE) continue
      if (out.size >= 2000 || total > MAX_ZIP * 3) break
      const part = await readEntry(zip, entry)
      total += part.length
      out.set(name, part)
    }
  } catch (e) {
    if (e instanceof UserError) throw e
    throw new UserError('This archive is damaged. Choose another file.', String(e))
  } finally { zip?.close() }
  return out
}
async function readEntry(zip: ZipFile, entry: Entry): Promise<Uint8Array> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of await zip.openReadStreamPromise(entry)) {
    size += (part as Buffer).length
    if (size > MAX_SUBTITLE) throw new UserError('This file is too large to be subtitles.')
    parts.push(part as Buffer)
  }
  return Buffer.concat(parts)
}
