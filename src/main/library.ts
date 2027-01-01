import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { move } from './move'
import { NO_SIGNS } from '@shared/defaults'
import type { Cue, MediaItem, MediaKind, MediaPatch, MediaSource, SubtitleOrigin, SubtitleTrack } from '@shared/types'
import { UserError } from './errors'
import { ANALYSIS_FILE } from './media/prepare'
import { Readings } from './readings'
import { SUBTITLE_EXTENSIONS, guessLang, langFromFilename, langLabel, readSubtitles, styledText } from './subtitles'
import { readJson, writeJson } from './store'

/** What item.json holds. Paths inside the item's folder are bare file names. */
interface StoredItem {
  version: 1
  id: string
  title: string
  kind: MediaKind
  source: MediaSource & { sizeBytes?: number }
  durationSec: number
  /** undefined: the local original is played directly */
  mediaFile?: string
  thumbFile?: string
  addedAt: number
  lastOpenedAt?: number
  lastPositionSec?: number
  subtitles: SubtitleTrack[]
  activeSubtitleId?: string
  translationSubtitleId?: string
  /** the subtitles whose signs and songs are drawn; without it, the app picks */
  signsSubtitleId?: string
  /** the sound isn't here yet, so it can be watched but not practiced */
  watchOnly?: boolean
  /** made since .ass files are kept as they were, so there is no need to look for them again */
  looksKept?: boolean
  /** the sound that is here is surely the one that is heard while watching; missing on what 1.10.1 and older fetched from Jellyfin */
  soundChecked?: boolean
}
interface Entry { dir: string; item: StoredItem; missing: boolean; /** how often its file came back; the player remembers that an address failed, so it needs a new one */ back?: number }
export interface NewSubtitle { label: string; lang: string; origin: SubtitleOrigin; cues: Cue[]; /** the .ass file as it was */ styled?: string }
export interface NewItem {
  title: string
  kind: MediaKind
  source: StoredItem['source']
  durationSec: number
  mediaFile?: string
  thumbFile?: string
  subtitles: NewSubtitle[]
}

const ID = /^[0-9a-f]{12}$/
const isItem = (v: unknown): v is StoredItem => {
  const i = v as StoredItem
  return !!i && ID.test(i.id) && typeof i.title === 'string' && !!i.source?.type && Array.isArray(i.subtitles)
}
const base = (lang: string): string => lang.split('-')[0]
const clampOffset = (n: number): number => (Number.isFinite(n) ? Math.round(Math.max(-3.6e6, Math.min(3.6e6, n))) : 0)

export class Library {
  private entries = new Map<string, Entry>()
  /** folders from the index that can't be read now, such as those on a drive that isn't plugged in */
  private away = new Set<string>()
  /** subtitles that were removed since the start, for whoever wants them back */
  readonly readings = new Readings((id) => this.entry(id).dir)
  private removed = new Map<string, { media: string; at: number; track: SubtitleTrack; cues: unknown; styled: string | null; active: boolean; translation: boolean }>()
  constructor(
    private readonly indexFile: string,
    private readonly defaultRoot: string,
    private readonly root: () => string | undefined,
    private readonly stats: (id: string) => { takeCount: number; bestScore?: number },
    private readonly changed: () => void,
  ) {}

  /** New items go here. Older ones stay where they were made when the setting changes. */
  private get home(): string {
    return this.root() ?? this.defaultRoot
  }

  async load(): Promise<void> {
    const index = await readJson<{ dirs?: string[] }>(this.indexFile)
    const roots = new Set([this.defaultRoot, this.home])
    const dirs = new Set<string>((index?.dirs ?? []).filter((d) => typeof d === 'string' && ID.test(basename(d))))
    for (const root of roots) {
      for (const name of await readdir(root).catch(() => [])) {
        if (ID.test(name)) dirs.add(join(root, name))
        // left over from a download or import that was cut off
        else if (name.startsWith('.work-')) await rm(join(root, name), { recursive: true, force: true }).catch(() => undefined)
      }
    }
    await Promise.all(
      [...dirs].map(async (dir) => {
        const item = await readJson<StoredItem>(join(dir, 'item.json'))
        if (isItem(item) && item.id === basename(dir)) {
          if (!this.entries.has(item.id)) this.entries.set(item.id, { dir, item, missing: false })
        } else if (!(await stat(dir).catch(() => null))) this.away.add(dir)
      }),
    )
    await this.checkOriginals()
    await this.saveIndex()
  }

  private saveIndex = (): Promise<void> => writeJson(this.indexFile, { version: 1, dirs: [...[...this.entries.values()].map((e) => e.dir), ...this.away] })
  private saveItem = (e: Entry): Promise<void> => writeJson(join(e.dir, 'item.json'), e.item)

  private async checkOriginals(): Promise<void> {
    await Promise.all(
      [...this.entries.values()].map(async (e) => {
        // Whether a server answers shows when something is played.
        if (e.item.source.type === 'jellyfin') return
        const path = this.playablePath(e)
        this.setMissing(e, !path || !(await stat(path).then((s) => s.isFile(), () => false)))
      }),
    )
  }

  private setMissing(e: Entry, missing: boolean): void {
    if (e.missing && !missing) e.back = (e.back ?? 0) + 1
    e.missing = missing
  }

  private playablePath(e: Entry): string | undefined {
    return e.item.mediaFile ? join(e.dir, e.item.mediaFile) : e.item.source.type === 'local' ? e.item.source.path : undefined
  }

  private entry(id: string): Entry {
    const e = this.entries.get(id)
    if (!e) throw new UserError('This item is no longer in the library.')
    return e
  }

  private view(e: Entry): MediaItem {
    const { version: _v, mediaFile: _m, soundChecked: _c, looksKept: _l, thumbFile, source, ...rest } = e.item
    const { sizeBytes: _s, ...plainSource } = source
    const path = this.playablePath(e)
    return {
      ...structuredClone(rest),
      source: plainSource as MediaSource,
      mediaUrl: source.type === 'jellyfin' ? `media://jellyfin/${source.streaming === 'hls' ? `hls/${rest.id}/master.m3u8` : `file/${rest.id}`}` : `media://item/${rest.id}/media${path ? extname(path).toLowerCase() : ''}${e.back ? `?${e.back}` : ''}`,
      analysisUrl: `media://item/${rest.id}/${ANALYSIS_FILE}`,
      ...(thumbFile ? { thumbUrl: `media://item/${rest.id}/thumb.jpg` } : {}),
      ...this.stats(rest.id),
      ...(e.missing ? { missing: true } : {}),
    }
  }

  /** The only way from a media:// URL to a file: three fixed names per known item. */
  filePath(id: string, name: string): string | undefined {
    const e = this.entries.get(id)
    if (!e) return undefined
    if (name === ANALYSIS_FILE) return join(e.dir, ANALYSIS_FILE)
    if (name === 'thumb.jpg') return e.item.thumbFile && join(e.dir, e.item.thumbFile)
    return /^media(\.[a-z0-9]+)?$/.test(name) ? this.playablePath(e) : undefined
  }

  list(): MediaItem[] {
    return [...this.entries.values()].map((e) => this.view(e)).sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))
  }
  async refresh(): Promise<MediaItem[]> {
    await this.checkOriginals()
    return this.list()
  }
  get(id: string): MediaItem | null {
    const e = this.entries.get(id)
    return e ? this.view(e) : null
  }
  /** For ffmpeg and the file manager. audio: which of its sound tracks is the one that is heard */
  playable(id: string): { path: string; thumb?: string; kind: MediaKind; title: string; audio?: number } {
    const e = this.entry(id)
    return { path: this.playablePath(e)!, thumb: e.item.thumbFile && join(e.dir, e.item.thumbFile), kind: e.item.kind, title: e.item.title, ...(e.item.source.type === 'jellyfin' && e.item.source.audio ? { audio: e.item.source.audio.nth } : {}) }
  }
  /** Lines that were recorded one by one have a picture and a time of their own, listed in shots.json. null: this item isn't like that */
  async shotOf(id: string, start: number, end: number): Promise<{ file?: string; at?: number } | null> {
    const { dir } = this.entry(id)
    const shots = await readJson<{ start: number; end: number; file?: string; at?: number }[]>(join(dir, 'shots.json'))
    if (!Array.isArray(shots)) return null
    const middle = (start + end) / 2
    const shot = shots.find((s) => middle >= s.start && middle <= s.end)
    const file = typeof shot?.file === 'string' ? resolve(dir, shot.file) : undefined
    return { ...(file?.startsWith(resolve(dir) + sep) ? { file } : {}), ...(Number.isFinite(shot?.at) ? { at: shot!.at! + Math.max(0, start - shot!.start) } : {}) }
  }
  findLocal(path: string): MediaItem | undefined {
    const wanted = resolve(path)
    for (const e of this.entries.values()) if (e.item.source.type === 'local' && resolve(e.item.source.path) === wanted) return this.view(e)
    return undefined
  }
  findYoutube(videoId: string, kind: MediaKind): MediaItem | undefined {
    for (const e of this.entries.values()) if (e.item.source.type === 'youtube' && e.item.source.videoId === videoId && e.item.kind === kind) return this.view(e)
    return undefined
  }

  findJellyfin(serverId: string, itemId: string): MediaItem | undefined {
    for (const e of this.entries.values()) if (e.item.source.type === 'jellyfin' && e.item.source.serverId === serverId && e.item.source.itemId === itemId) return this.view(e)
    return undefined
  }
  /** The sound of something that could only be watched until now. */
  async putAnalysis(id: string, wav: string): Promise<void> {
    const e = this.entry(id)
    // the library may have moved to another disk since this item was made
    await move(wav, join(e.dir, ANALYSIS_FILE)).catch(() => copyFile(wav, join(e.dir, ANALYSIS_FILE)))
    delete e.item.watchOnly
    e.item.soundChecked = true
    await this.saveItem(e)
    this.changed()
  }
  /** Sounds from this server that may be the wrong one of several. */
  uncheckedSounds(serverId: string): { id: string; source: Extract<MediaSource, { type: 'jellyfin' }> }[] {
    return [...this.entries.values()].flatMap(({ item: { id, source, watchOnly, soundChecked } }) => (source.type === 'jellyfin' && source.serverId === serverId && !watchOnly && !soundChecked ? [{ id, source }] : []))
  }
  async soundIsRight(id: string): Promise<void> {
    const e = this.entry(id)
    e.item.soundChecked = true
    await this.saveItem(e)
  }
  /** Forgets the sound and all that was measured in it, so that it is fetched anew. Takes and subtitle lines stay. */
  async dropSound(id: string): Promise<void> {
    const e = this.entry(id)
    for (const name of await readdir(e.dir)) if (name === ANALYSIS_FILE || name === 'pitch.json' || /^whisper-.*\.json$/.test(name)) await rm(join(e.dir, name), { force: true })
    for (const track of e.item.subtitles) {
      // when each word is said was heard in that sound
      if (!track.timed && track.origin !== 'generated' && track.origin !== 'whisper') continue
      const file = join(e.dir, 'subtitles', `${track.id}.json`)
      const cues = await readJson<Cue[]>(file)
      if (Array.isArray(cues)) await writeJson(file, cues.map(({ words: _w, ...c }) => c))
      track.timed = undefined
    }
    e.item.watchOnly = true
    await this.saveItem(e)
    this.changed()
  }

  /** A sentence of a book that the same voice has already said. */
  findFromBook(text: string, style: number, book: string): MediaItem | undefined {
    for (const e of this.entries.values()) {
      const s = e.item.source
      if (s.type === 'voice' && s.book?.id === book && s.text === text && s.style === style && !e.missing) return this.view(e)
    }
    return undefined
  }
  /** A sentence that the same voice has already said in the same way. Those of books are listed nowhere, so they are kept apart. */
  findSaid(source: Extract<MediaSource, { type: 'voice' }>): MediaItem | undefined {
    const key = (s: typeof source): string => JSON.stringify([s.text, s.style, s.accents, s.book?.id])
    for (const e of this.entries.values()) if (e.item.source.type === 'voice' && !e.missing && key(e.item.source) === key(source)) return this.view(e)
    return undefined
  }

  /** A file that was moved and imported again gets its old item back, with takes and analysis. */
  async relink(path: string, sizeBytes: number): Promise<MediaItem | undefined> {
    await this.checkOriginals()
    for (const e of this.entries.values()) {
      const s = e.item.source
      if (s.type !== 'local' || s.sizeBytes !== sizeBytes || basename(s.path) !== basename(path)) continue
      if (await stat(s.path).catch(() => null)) continue
      s.path = path
      this.setMissing(e, false)
      await this.saveItem(e)
      this.changed()
      return this.view(e)
    }
    return undefined
  }

  /** The learner showed where a file is now. Others that went to the same folder are found with it. */
  async found(id: string, path: string, sizeBytes: number): Promise<MediaItem> {
    const e = this.entry(id)
    if (e.item.source.type !== 'local') throw new UserError('This item did not come from a file on your computer.')
    const other = this.findLocal(path)
    if (other && other.id !== id) throw new UserError('This file is already in your library.', path)
    e.item.source.path = path
    e.item.source.sizeBytes = sizeBytes
    this.setMissing(e, false)
    await this.saveItem(e)
    for (const x of [...this.entries.values()]) {
      const s = x.item.source
      if (!x.missing || s.type !== 'local') continue
      const near = join(dirname(path), basename(s.path))
      const size = await stat(near).then((f) => (f.isFile() ? f.size : -1), () => -1)
      if (size === s.sizeBytes) await this.relink(near, size)
    }
    this.changed()
    return this.view(e)
  }

  /** A scratch folder on the same disk as the library, so that finishing is a rename. */
  async workDir(): Promise<string> {
    const dir = join(this.home, `.work-${randomUUID().slice(0, 8)}`)
    try {
      await mkdir(dir, { recursive: true })
    } catch (e) {
      if (this.root()) throw new UserError(`Yokuyo can't write to the library folder “${this.home}”. Choose another one in Settings.`, String(e))
      throw e
    }
    return dir
  }

  /** Turns a finished work folder into an item. */
  async add(work: string, fresh: NewItem): Promise<MediaItem> {
    const id = randomUUID().replace(/-/g, '').slice(0, 12)
    const item: StoredItem = {
      version: 1, id, title: fresh.title, kind: fresh.kind, source: fresh.source, durationSec: fresh.durationSec,
      mediaFile: fresh.mediaFile, thumbFile: fresh.thumbFile, addedAt: Date.now(), subtitles: [], looksKept: true, ...(fresh.source.type === 'jellyfin' ? { watchOnly: true } : {}),
    }
    const entry: Entry = { dir: join(dirname(work), id), item, missing: false }
    await this.putTracks(work, item, fresh.subtitles)
    await writeJson(join(work, 'item.json'), item)
    await move(work, entry.dir)
    this.entries.set(id, entry)
    await this.saveIndex()
    this.changed()
    return this.view(entry)
  }

  private async putTracks(dir: string, item: StoredItem, subs: NewSubtitle[]): Promise<void> {
    const sizes = new Map<string, number>()
    for (const s of subs) {
      const track: SubtitleTrack = { id: randomUUID().slice(0, 8), label: this.freeLabel(item, s.label), lang: s.lang, origin: s.origin, offsetMs: 0 }
      await writeJson(join(dir, 'subtitles', `${track.id}.json`), s.cues)
      if (s.styled) await writeFile(join(dir, 'subtitles', `${track.id}.ass`), s.styled)
      item.subtitles.push(track)
      sizes.set(track.id, s.cues.length)
    }
    // fill empty choices only; what the user picked stays
    const rank: Record<SubtitleOrigin, number> = { sample: 0, voice: 0, asbplayer: 0, youtube: 1, local: 1, jellyfin: 1, jimaku: 1, 'youtube-auto': 2, whisper: 3, generated: 4 }
    const best = (lang: string): string | undefined =>
      item.subtitles
        .filter((t) => base(t.lang) === lang)
        // among equals the longest: signs-only and forced tracks are short
        .sort((a, b) => rank[a.origin] - rank[b.origin] || (sizes.get(b.id) ?? 0) - (sizes.get(a.id) ?? 0))[0]?.id
    item.activeSubtitleId ??= best('ja') ?? (item.subtitles.length === 1 && item.subtitles[0].lang === 'und' ? item.subtitles[0].id : undefined)
    item.translationSubtitleId ??= best('en') ?? item.subtitles.find((t) => t.id !== item.activeSubtitleId && t.lang !== 'und' && base(t.lang) !== 'ja')?.id
  }

  private freeLabel(item: StoredItem, wanted: string): string {
    const taken = new Set(item.subtitles.map((t) => t.label))
    let label = wanted.trim() || 'Subtitles'
    for (let n = 2; taken.has(label); n++) label = `${wanted.trim() || 'Subtitles'} ${n}`
    return label
  }

  async update(id: string, patch: MediaPatch): Promise<MediaItem> {
    const e = this.entry(id)
    const has = (k: keyof MediaPatch): boolean => Object.hasOwn(patch, k)
    if (typeof patch.title === 'string' && patch.title.trim()) e.item.title = patch.title.trim().slice(0, 500)
    for (const k of ['lastOpenedAt', 'lastPositionSec'] as const) if (has(k) && (patch[k] === undefined || Number.isFinite(patch[k]))) e.item[k] = patch[k]
    for (const k of ['activeSubtitleId', 'translationSubtitleId', 'signsSubtitleId'] as const) {
      if (has(k) && (!patch[k] || (k === 'signsSubtitleId' && patch[k] === NO_SIGNS) || e.item.subtitles.some((t) => t.id === patch[k]))) e.item[k] = patch[k] || undefined
    }
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  async remove(id: string): Promise<void> {
    const e = this.entries.get(id)
    if (!e) return
    this.entries.delete(id)
    await this.saveIndex()
    // the folder holds only files the app made; a local original lives elsewhere
    await rm(e.dir, { recursive: true, force: true, maxRetries: 3 })
    this.changed()
  }

  /** A recording that grows: more sound at its end, and lines for it. `drop` says which lines the new ones replace. */
  async extend(id: string, more: { durationSec: number; subtitles: NewSubtitle[]; drop: (cueId: string) => boolean; sound: (dir: string) => Promise<void> }): Promise<MediaItem> {
    const e = this.entry(id)
    await more.sound(e.dir)
    await rm(join(e.dir, 'pitch.json'), { force: true }) // it was measured without the new part
    e.item.durationSec = more.durationSec
    e.back = (e.back ?? 0) + 1 // the player may still know the shorter file
    const fresh: NewSubtitle[] = []
    for (const s of more.subtitles) {
      const own = e.item.subtitles.find((t) => t.origin === s.origin && t.lang === s.lang)
      const was = own ? await this.cues(id, own.id).catch(() => null) : null
      if (!own || !was) fresh.push(s)
      const old = (was ?? []).filter((c) => more.drop(c.id))
      // lines that were split or edited by hand are a copy, which needs the new ones too
      for (const track of e.item.subtitles) {
        const copy = s.origin === 'asbplayer' && track.origin === 'generated' && track.lang === s.lang
        if (!(copy || (was && track === own))) continue
        const file = join(e.dir, 'subtitles', `${track.id}.json`)
        const cues = await readJson<Cue[]>(file)
        if (!Array.isArray(cues)) continue
        const by = track.offsetMs / 1000
        const replaced = (c: Cue): boolean => more.drop(c.id) || (copy && old.some((o) => { const mid = (c.start + c.end) / 2 + by; return mid > o.start && mid < o.end }))
        await writeJson(file, [...cues.filter((c) => !replaced(c)), ...s.cues.map((c) => ({ ...c, start: c.start - by, end: c.end - by }))])
        if (track.timed) track.timed = undefined
      }
    }
    if (fresh.length) await this.putTracks(e.dir, e.item, fresh)
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  // ───────── subtitles ─────────
  private track(e: Entry, trackId: string): SubtitleTrack {
    const t = e.item.subtitles.find((s) => s.id === trackId)
    if (!t) throw new UserError('This subtitle track no longer exists.')
    return t
  }

  async cues(id: string, trackId: string): Promise<Cue[]> {
    const e = this.entry(id)
    const track = this.track(e, trackId)
    const cues = await readJson<Cue[]>(join(e.dir, 'subtitles', `${track.id}.json`))
    if (!Array.isArray(cues)) throw new UserError('This subtitle track is damaged. Remove it and add it again.')
    const by = track.offsetMs / 1000
    if (!by) return this.readings.add(id, cues)
    const move = (t: number): number => Math.max(0, Math.round((t + by) * 1000) / 1000)
    return this.readings.add(id, cues
      .map((c) => ({ ...c, start: move(c.start), end: move(c.end), ...(c.words ? { words: c.words.map((w) => ({ ...w, start: move(w.start), end: move(w.end) })) } : {}) }))
      .filter((c) => c.end > c.start))
  }

  async addTracks(id: string, subs: NewSubtitle[], replaceAuto = false, toPhrase = false): Promise<MediaItem> {
    const e = this.entry(id)
    if (replaceAuto) for (const s of subs) {
      // fetching the same YouTube track again refreshes it
      const old = e.item.subtitles.find((t) => t.origin === s.origin && t.lang === s.lang)
      if (!old) continue
      await writeJson(join(e.dir, 'subtitles', `${old.id}.json`), s.cues)
      old.timed = undefined // the new lines have no word times of Whisper's
      subs = subs.filter((x) => x !== s)
    }
    await this.putTracks(e.dir, e.item, subs)
    if (toPhrase) for (const t of e.item.subtitles.slice(-subs.length)) t.toPhrase = true
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  /** Subtitles made by the app itself get a track of their own; nothing that is there is replaced. */
  async addWritten(id: string, label: string, cues: Cue[], toPhrase = false): Promise<{ item: MediaItem; trackId: string }> {
    const item = await this.addTracks(id, [{ label, lang: 'ja', origin: 'whisper', cues }], false, toPhrase)
    return { item, trackId: item.subtitles.at(-1)!.id }
  }

  async saveCues(id: string, label: string, lang: string, cues: Cue[], replaceTrackId?: string): Promise<{ item: MediaItem; trackId: string }> {
    const e = this.entry(id)
    const used = new Set<string>()
    const clean: Cue[] = cues
      .filter((c) => Number.isFinite(c.start) && c.end > c.start)
      .sort((a, b) => a.start - b.start)
      .map((c) => {
        let cid = String(c.id || `c${Math.round(c.start * 1000)}`)
        while (used.has(cid)) cid += 'b'
        used.add(cid)
        return { id: cid, start: c.start, end: c.end, text: String(c.text ?? ''), ...(c.words?.length ? { words: c.words } : {}), ...(c.said?.length ? { said: c.said } : {}) }
      })
    let track = replaceTrackId ? e.item.subtitles.find((t) => t.id === replaceTrackId) : undefined
    if (track) {
      track.label = label.trim() || track.label
      track.lang = lang || track.lang
      track.toPhrase = undefined
      track.offsetMs = 0 // the times that come in are what was on screen, offset included
    } else {
      track = { id: randomUUID().slice(0, 8), label: this.freeLabel(e.item, label), lang: lang || 'und', origin: 'generated', offsetMs: 0 }
      e.item.subtitles.push(track)
      e.item.activeSubtitleId ??= track.id
    }
    await writeJson(join(e.dir, 'subtitles', `${track.id}.json`), clean)
    await this.readings.carry(id, clean)
    await this.saveItem(e)
    this.changed()
    return { item: this.view(e), trackId: track.id }
  }

  /** The words of a track get times; its lines and their text stay. The nudge is not part of the file, so neither is it here. */
  async setTimed(id: string, trackId: string, change: (cues: Cue[]) => Cue[]): Promise<MediaItem> {
    const e = this.entry(id)
    const track = this.track(e, trackId)
    const file = join(e.dir, 'subtitles', `${track.id}.json`)
    const cues = await readJson<Cue[]>(file)
    if (!Array.isArray(cues)) throw new UserError('This subtitle track is damaged. Remove it and add it again.')
    await writeJson(file, change(cues))
    track.timed = true
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  async setOffset(id: string, trackId: string, offsetMs: number): Promise<MediaItem> {
    const e = this.entry(id)
    this.track(e, trackId).offsetMs = clampOffset(offsetMs)
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  async removeTrack(id: string, trackId: string): Promise<MediaItem> {
    const e = this.entry(id)
    const track = this.track(e, trackId)
    const file = join(e.dir, 'subtitles', `${track.id}.json`)
    this.removed.set(track.id, { media: id, at: e.item.subtitles.indexOf(track), track, cues: await readJson(file), styled: await this.styled(id, trackId), active: e.item.activeSubtitleId === track.id, translation: e.item.translationSubtitleId === track.id })
    e.item.subtitles = e.item.subtitles.filter((t) => t !== track)
    if (e.item.activeSubtitleId === track.id) e.item.activeSubtitleId = undefined
    if (e.item.translationSubtitleId === track.id) e.item.translationSubtitleId = undefined
    await this.putTracks(e.dir, e.item, []) // next best track takes over
    await this.saveItem(e)
    await rm(file, { force: true })
    await rm(file.replace(/json$/, 'ass'), { force: true })
    this.changed()
    return this.view(e)
  }

  /** Puts subtitles that were just removed back where they were. */
  async restoreTrack(id: string, trackId: string): Promise<MediaItem> {
    const e = this.entry(id)
    const old = this.removed.get(trackId)
    if (!old || old.media !== id) throw new UserError('These subtitles can’t be brought back anymore.')
    if (old.cues) await writeJson(join(e.dir, 'subtitles', `${trackId}.json`), old.cues)
    if (old.styled) await writeFile(join(e.dir, 'subtitles', `${trackId}.ass`), old.styled)
    this.removed.delete(trackId)
    e.item.subtitles.splice(old.at, 0, old.track)
    if (old.active) e.item.activeSubtitleId = trackId
    if (old.translation) e.item.translationSubtitleId = trackId
    await this.saveItem(e)
    this.changed()
    return this.view(e)
  }

  // ───────── the look of .ass files ─────────
  folder = (id: string): string => this.entry(id).dir
  looksKept = (id: string): boolean => !!this.entry(id).item.looksKept
  /** The .ass file a track was made of, if it was one. */
  async styled(id: string, trackId: string): Promise<string | null> {
    const e = this.entry(id)
    return readFile(join(e.dir, 'subtitles', `${this.track(e, trackId).id}.ass`), 'utf8').catch(() => null)
  }
  /** Finds the track that was made of this file, by its lines, and keeps the file beside it. */
  async putStyled(id: string, text: string, cues: Cue[]): Promise<void> {
    const e = this.entry(id)
    const lines = new Set(cues.map((c) => `${c.id}|${c.text}`))
    let best: { track: SubtitleTrack; like: number } | undefined
    for (const track of e.item.subtitles) {
      if (track.origin !== 'local' && track.origin !== 'jellyfin') continue
      if ((await this.styled(id, track.id)) !== null) continue
      const own = await readJson<Cue[]>(join(e.dir, 'subtitles', `${track.id}.json`))
      if (!Array.isArray(own) || !own.length) continue
      const both = own.filter((c) => lines.has(`${c.id}|${c.text}`)).length
      const like = both / Math.min(own.length, lines.size) + both / Math.max(own.length, lines.size)
      if (both >= Math.min(own.length, lines.size) * 0.8 && like > (best?.like ?? 0)) best = { track, like }
    }
    if (best) await writeFile(join(e.dir, 'subtitles', `${best.track.id}.ass`), text)
  }

  // ───────── analysis cache ─────────
  loadAnalysis = (id: string): Promise<unknown | null> => readJson(join(this.entry(id).dir, 'pitch.json'))
  /** What Whisper heard, for each model. */
  loadTranscript = (id: string, model: string): Promise<unknown | null> => readJson(join(this.entry(id).dir, `whisper-${model}.json`))
  saveTranscript = (id: string, model: string, data: unknown): Promise<void> => writeJson(join(this.entry(id).dir, `whisper-${model}.json`), data)
  saveAnalysis = (id: string, data: unknown): Promise<void> => writeJson(join(this.entry(id).dir, 'pitch.json'), data ?? null)
}

/** Reads a subtitle file of the user's. `mediaBase` is the media file's name without extension, for the suffix. */
export async function readSubtitleFile(path: string, mediaBase = ''): Promise<NewSubtitle> {
  const name = basename(path)
  if (!SUBTITLE_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())) {
    throw new UserError(`“${name}” isn't a subtitle file Yokuyo can read. It takes .srt, .vtt, .ass and .ssa.`)
  }
  if ((await stat(path)).size > 50e6) throw new UserError(`“${name}” is too large to be a subtitle file.`)
  return subtitleFrom(await readFile(path), name, mediaBase)
}

/** The same for one that doesn't come from the disk. */
export function subtitleFrom(bytes: Uint8Array, name: string, mediaBase = ''): NewSubtitle {
  let cues: Cue[]
  let styled: string | undefined
  try {
    cues = readSubtitles(bytes, name)
    styled = styledText(bytes, name)
  } catch (e) {
    throw new UserError(`“${name}” is damaged and can't be read.`, String(e))
  }
  if (!cues.length) throw new UserError(`There are no spoken lines in “${name}”.`)
  const stem = basename(name, extname(name))
  const heard = guessLang(cues.map((c) => c.text))
  const lang = heard === 'ja' ? 'ja' : (langFromFilename(stem, mediaBase) ?? heard)
  return { label: lang === 'und' ? stem : `${langLabel(lang)} (${extname(name).slice(1).toLowerCase()})`, lang, origin: 'local', cues, ...(styled ? { styled } : {}) }
}

