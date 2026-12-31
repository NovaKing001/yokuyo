import { randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { JellyfinHome, JellyfinPage, JellyfinReport, JellyfinStatus, MediaItem, MediaSource } from '@shared/types'
import { CancelledError, UserError, isCancelled } from '../errors'
import type { JobContext, JobOutcome } from '../jobs'
import type { Library, NewSubtitle } from '../library'
import type { Ffmpeg } from '../media/ffmpeg'
import { ANALYSIS_FILE, THUMB_FILE } from '../media/prepare'
import { ensureCanonicalWav } from '../media/wav'
import { parseRange } from '../range'
import { atomicWrite, readJson } from '../store'
import { decodeText, guessLang, langLabel, readSubtitles, styledText } from '../subtitles'
import { normaliseLang } from '../subtitles/clean'
import { FarSound } from './far-sound'
import { JellyfinClient, PROFILE, TICKS, authHeader, entryOf, isJfId, planStream, serverAddresses, soundsIn, titleOf, withoutKey, type Fetch, type JfItem, type JfSource, type Login } from './client'

/** Locks the sign-in away with the password store of the desktop, where there is one. */
export interface Vault { available(): boolean; lock(text: string): string; open(locked: string): string }
interface Saved { version: 1; deviceId: string; login?: Omit<Login, 'token'>; locked?: string; token?: string }
type Source = Extract<MediaSource, { type: 'jellyfin' }>

const CHUNK = 2 * 1024 * 1024
const PAGE = 60
const FIELDS = 'fields=PrimaryImageAspectRatio&enableImageTypes=Primary&imageTypeLimit=1'
/** Jellyfin writes another font into the subtitles it hands out where they ask for Arial. */
const withArial = (ass: string): string => ass.replace(/^(\s*Style\s*:[^,]*,)Arial Unicode MS,/gim, '$1Arial,')
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Just the sound of a file, made small by the server. */
const soundPath = (s: Source, bitRate: number, channels: number): string => `/Audio/${s.itemId}/stream.ogg?static=false&audioCodec=opus&audioBitRate=${bitRate}&maxAudioChannels=${channels}&mediaSourceId=${encodeURIComponent(s.sourceId)}`

/** The learner's own Jellyfin server: signing in, looking around, and playing from it. The page never sees the token. */
export class Jellyfin {
  private saved: Saved = { version: 1, deviceId: randomUUID() }
  private login?: Login
  private quick?: { client: JellyfinClient; secret: string; stop: boolean }
  /** by item of the library: the play session the server knows */
  private sessions = new Map<string, string>()
  private loop?: { server: Server; secret: string; port: number }

  constructor(private readonly o: { file: string; version: string; fetch: Fetch; vault: Vault; library: Library; ffmpeg: Ffmpeg; enabled: () => boolean; changed: (s: JellyfinStatus) => void }) {}

  async load(): Promise<void> {
    const saved = await readJson<Saved>(this.o.file)
    if (saved?.version !== 1 || typeof saved.deviceId !== 'string') return
    this.saved = saved
    if (!saved.login) return
    try {
      const token = saved.locked ? this.o.vault.open(saved.locked) : saved.token
      if (token) this.login = { ...saved.login, token }
    } catch (e) { console.warn('The Jellyfin sign-in could not be unlocked', (e as Error).message) }
  }
  private async save(login?: Login): Promise<void> {
    this.login = login
    const { token, ...rest } = login ?? { token: '' }
    let kept: Partial<Saved> = {}
    if (login) {
      try { if (this.o.vault.available()) kept = { locked: this.o.vault.lock(token) } } catch { /* the store refused */ }
      if (!kept.locked) kept = { token }
    }
    this.saved = { version: 1, deviceId: this.saved.deviceId, ...(login ? { login: rest as Omit<Login, 'token'> } : {}), ...kept }
    await atomicWrite(this.o.file, JSON.stringify(this.saved), 0o600)
    this.o.changed(this.status())
  }
  status = (): JellyfinStatus => (this.login ? { signedIn: true, server: this.login.server, url: this.login.url, user: this.login.user, locked: !!this.saved.locked } : { signedIn: false })

  private header = (token?: string): string => authHeader({ deviceId: this.saved.deviceId, version: this.o.version, token })
  private client(): JellyfinClient {
    if (!this.o.enabled()) throw new UserError('Jellyfin is off. Turn it on in Settings, Parts of Yokuyo.')
    const { login } = this
    if (!login) throw new UserError('Sign in to your Jellyfin server in Settings first.')
    return new JellyfinClient(this.o.fetch, login.url, () => this.header(login.token), () => { if (this.login === login) void this.save().catch(() => undefined) })
  }

  // ───────── signing in ─────────
  private async find(typed: string): Promise<{ client: JellyfinClient; id: string; name: string }> {
    const all = serverAddresses(typed)
    if (!all.length) throw new UserError("That isn't an address. It should look like http://192.168.1.20:8096 or https://jellyfin.example.com.")
    let last: unknown
    for (const url of all) {
      try {
        const client = new JellyfinClient(this.o.fetch, url, () => this.header())
        const info = await client.json<{ Id?: string; ServerName?: string; ProductName?: string }>('/System/Info/Public', { timeoutMs: 8000 })
        if (info.Id) return { client, id: info.Id, name: info.ServerName || 'Jellyfin' }
      } catch (e) { last = e }
    }
    throw new UserError(`There is no Jellyfin server at ${all[0]}. Use the address you open in the browser, with https:// if it has that.`, String(last))
  }
  private async finish(client: JellyfinClient, server: { id: string; name: string }, res: { AccessToken?: string; User?: { Id: string; Name: string } }): Promise<JellyfinStatus> {
    if (!res.AccessToken || !res.User) throw new UserError('Jellyfin did not let Yokuyo in. Try again.')
    await this.save({ url: client.url, token: res.AccessToken, userId: res.User.Id, user: res.User.Name, serverId: server.id, server: server.name })
    void this.checkSounds()
    return this.status()
  }
  async signIn(o: { url: string; user: string; password: string }): Promise<JellyfinStatus> {
    const { client, id, name } = await this.find(o.url)
    const res = await client.raw('/Users/AuthenticateByName', { method: 'POST', body: { Username: String(o.user), Pw: String(o.password) }, timeoutMs: 20_000 })
    if (res.status === 401 || res.status === 403) throw new UserError('Jellyfin doesn’t accept this user name and password.')
    if (!res.ok) throw new UserError(`Jellyfin reported a problem (${res.status}). Try again.`)
    return this.finish(client, { id, name }, await res.json() as never)
  }
  /** Shows a code that the learner confirms where they are signed in already, so no password is typed here. */
  async quickStart(url: string): Promise<{ code: string }> {
    this.quickStop()
    const { client } = await this.find(url)
    const res = await client.raw('/QuickConnect/Initiate', { method: 'POST', timeoutMs: 15_000 })
    if (!res.ok) throw new UserError('Quick Connect is turned off on this server. Sign in with your user name and password.')
    const { Secret, Code } = (await res.json()) as { Secret: string; Code: string }
    this.quick = { client, secret: Secret, stop: false }
    return { code: Code }
  }
  /** Waits until the code was confirmed; null when it was stopped. */
  async quickWait(): Promise<JellyfinStatus | null> {
    const { quick } = this
    if (!quick) return null
    for (const end = Date.now() + 5 * 60_000; Date.now() < end;) {
      if (quick.stop) return null
      const state = await quick.client.json<{ Authenticated?: boolean }>(`/QuickConnect/Connect?secret=${encodeURIComponent(quick.secret)}`)
      if (quick.stop) return null
      if (state.Authenticated) {
        const info = await quick.client.json<{ Id: string; ServerName?: string }>('/System/Info/Public')
        return this.finish(quick.client, { id: info.Id, name: info.ServerName || 'Jellyfin' }, await quick.client.json('/Users/AuthenticateWithQuickConnect', { method: 'POST', body: { Secret: quick.secret } }))
      }
      await wait(2000)
    }
    throw new UserError('The code has run out. Start again to get a new one.')
  }
  quickStop(): void { if (this.quick) this.quick.stop = true; this.quick = undefined }
  async signOut(): Promise<JellyfinStatus> {
    try { await this.client().raw('/Sessions/Logout', { method: 'POST', timeoutMs: 5000 }) } catch { /* forgotten here all the same */ }
    await this.save()
    return this.status()
  }

  // ───────── looking around ─────────
  async home(): Promise<JellyfinHome> {
    const c = this.client()
    void this.checkSounds()
    const user = `userId=${this.login!.userId}`
    type List = { Items?: JfItem[] }
    const [views, resume, next] = await Promise.all([
      c.json<List>(`/UserViews?${user}`),
      c.json<List>(`/UserItems/Resume?${user}&limit=12&mediaTypes=Video&${FIELDS}`).catch((): List => ({})),
      c.json<List>(`/Shows/NextUp?${user}&limit=12&${FIELDS}`).catch((): List => ({})),
    ])
    const known = new Set(resume.Items?.map((i) => i.Id))
    return {
      libraries: (views.Items ?? []).filter((v) => !/^(books|photos|livetv|playlists)$/i.test(v.CollectionType ?? '')).map((v) => ({ ...entryOf(v), kind: 'folder' as const, about: '' })),
      resume: (resume.Items ?? []).map((i) => entryOf(i)), next: (next.Items ?? []).filter((i) => !known.has(i.Id)).map((i) => entryOf(i)),
    }
  }
  async browse(o: { parentId?: string; search?: string; start?: number }): Promise<JellyfinPage> {
    const c = this.client()
    const start = Math.max(0, Math.trunc(Number(o.start) || 0))
    const q = new URLSearchParams({ userId: this.login!.userId, startIndex: String(start), limit: String(PAGE), fields: 'PrimaryImageAspectRatio', enableImageTypes: 'Primary', imageTypeLimit: '1' })
    const search = typeof o.search === 'string' ? o.search.trim().slice(0, 200) : ''
    let parent: JfItem | undefined
    if (search) {
      q.set('searchTerm', search); q.set('recursive', 'true'); q.set('includeItemTypes', 'Series,Movie,Episode,Video,MusicVideo')
    } else {
      if (!isJfId(o.parentId)) throw new UserError('Jellyfin no longer has this.')
      parent = await c.json<JfItem>(`/Items/${o.parentId}?userId=${this.login!.userId}`)
      q.set('parentId', o.parentId)
      if (parent.CollectionType === 'tvshows') { q.set('recursive', 'true'); q.set('includeItemTypes', 'Series') } else if (parent.CollectionType === 'movies') { q.set('recursive', 'true'); q.set('includeItemTypes', 'Movie') }
      q.set('sortBy', parent.Type === 'Season' || parent.Type === 'Series' ? 'ParentIndexNumber,IndexNumber,SortName' : 'IsFolder,SortName')
      q.set('sortOrder', 'Ascending')
    }
    const list = await c.json<{ Items?: JfItem[]; TotalRecordCount?: number }>(`/Items?${q}`)
    return { title: search ? '' : parent?.Name ?? '', entries: (list.Items ?? []).map((i) => entryOf(i, parent?.Type === 'Season')), total: list.TotalRecordCount ?? 0, start }
  }

  // ───────── the library ─────────
  private item(mediaId: string): { item: MediaItem; source: Source } {
    const item = this.o.library.get(mediaId)
    if (!item || item.source.type !== 'jellyfin') throw new UserError('This item is no longer in the library.')
    if (this.login && item.source.serverId !== this.login.serverId) throw new UserError('This video is on another Jellyfin server than the one you are signed in to.')
    return { item, source: item.source }
  }
  /** Puts something from the server into the library, to be watched. Nothing but its picture and its subtitles is copied. */
  async open(id: string): Promise<MediaItem> {
    if (!isJfId(id)) throw new UserError('Jellyfin no longer has this.')
    const c = this.client()
    const { library } = this.o
    const jf = await c.json<JfItem>(`/Items/${id}?userId=${this.login!.userId}`)
    const [source] = jf.MediaSources ?? []
    if (!source) throw new UserError('Jellyfin has no file for this.')
    const at = (jf.UserData?.PlaybackPositionTicks ?? 0) / TICKS
    let item = library.findJellyfin(this.login!.serverId, id)
    if (!item) {
      const dir = await library.workDir()
      try {
        const thumbFile = await this.picture(c, jf, dir)
        item = await library.add(dir, {
          title: titleOf(jf), kind: source.MediaStreams?.some((s) => s.Type === 'Video') ? 'video' : 'audio', durationSec: (jf.RunTimeTicks ?? 0) / TICKS, thumbFile, subtitles: [],
          source: { type: 'jellyfin', serverId: this.login!.serverId, itemId: id, sourceId: source.Id, ...planStream(source) },
        })
      } catch (e) { await rm(dir, { recursive: true, force: true }); throw e }
    }
    if (at > 1) item = await library.update(item.id, { lastPositionSec: at })
    if (!item.subtitles.length) {
      // Subtitles inside a big file take the server a while. The video doesn't wait for them.
      const work = this.subtitles(c, id, source, item.id)
      await Promise.race([work, wait(4000)])
      item = library.get(item.id) ?? item
    }
    return item
  }
  private async picture(c: JellyfinClient, jf: JfItem, dir: string): Promise<string | undefined> {
    if (!jf.ImageTags?.Primary) return undefined
    try {
      const res = await c.ok(`/Items/${jf.Id}/Images/Primary?maxWidth=640&quality=85&format=Jpg`)
      await writeFile(join(dir, THUMB_FILE), Buffer.from(await res.arrayBuffer()))
      return THUMB_FILE
    } catch { return undefined }
  }
  private busy = new Map<string, Promise<void>>()
  private subtitles(c: JellyfinClient, id: string, source: JfSource, mediaId: string): Promise<void> {
    const work = this.busy.get(mediaId) ?? this.fetchSubtitles(c, id, source, mediaId).finally(() => this.busy.delete(mediaId))
    this.busy.set(mediaId, work)
    return work
  }
  /** Resolves when the subtitles of a video have arrived, or right away. */
  settled = async (mediaId: string): Promise<void> => { await this.busy.get(mediaId)?.catch(() => undefined) }
  /** What the server knows about a video, for finding it elsewhere. */
  async about(item: MediaItem): Promise<{ titles: string[]; season?: number; episode?: number; movie?: boolean; anilist?: number; tmdb?: string; file?: string }> {
    const { source } = this.item(item.id)
    const c = this.client()
    const get = (id: string): Promise<JfItem> => c.json<JfItem>(`/Items/${id}?userId=${this.login!.userId}`)
    const jf = await get(source.itemId)
    const episode = jf.Type === 'Episode'
    // the numbers of the databases belong to the series, not to its episodes
    const show = episode && isJfId(jf.SeriesId) ? await get(jf.SeriesId).catch(() => undefined) : episode ? undefined : jf
    const id = (name: string): number | undefined => { const [, v] = Object.entries(show?.ProviderIds ?? {}).find(([k]) => k.toLowerCase() === name) ?? []; return v && /^\d{1,9}$/.test(v) ? Number(v) : undefined }
    const tmdb = id('tmdb')
    return {
      titles: [...new Set([show?.OriginalTitle, episode ? jf.SeriesName : jf.Name, show?.Name].map((t) => t?.trim()).filter((t): t is string => !!t))],
      ...(episode ? { season: jf.ParentIndexNumber, episode: jf.IndexNumber } : { movie: jf.Type === 'Movie' }), anilist: id('anilist'), ...(tmdb ? { tmdb: `${episode ? 'tv' : 'movie'}:${tmdb}` } : {}),
      file: jf.MediaSources?.find((s) => s.Id === source.sourceId)?.Name,
    }
  }
  private async fetchSubtitles(c: JellyfinClient, id: string, source: JfSource, mediaId: string): Promise<void> {
    const rank = (l?: string): number => (/^ja|^jpn/i.test(l ?? '') ? 0 : /^en/i.test(l ?? '') ? 1 : l && l !== 'und' ? 3 : 2)
    const streams = (source.MediaStreams ?? []).filter((s) => s.Type === 'Subtitle' && s.IsTextSubtitleStream).sort((a, b) => rank(a.Language) - rank(b.Language)).slice(0, 8)
    const found: NewSubtitle[] = []
    for (const s of streams) {
      const kind = /^(ass|ssa)$/i.test(s.Codec ?? '') ? 'ass' : 'srt'
      try {
        const res = await c.ok(`/Videos/${id}/${encodeURIComponent(source.Id)}/Subtitles/${s.Index}/Stream.${kind}`, { timeoutMs: 10 * 60_000 })
        const bytes = new Uint8Array(await res.arrayBuffer())
        const cues = readSubtitles(bytes, `jellyfin.${kind}`)
        if (!cues.length) continue
        const heard = guessLang(cues.map((q) => q.text))
        const lang = heard === 'ja' ? 'ja' : (normaliseLang(s.Language) ?? heard)
        const what = s.Title?.trim() || (s.IsForced ? 'forced' : '')
        found.push({ label: [lang === 'und' ? 'Subtitles' : langLabel(lang), what && `(${what.slice(0, 60)})`].filter(Boolean).join(' '), lang, origin: 'jellyfin', cues, ...(kind === 'ass' ? { styled: withArial(styledText(bytes, 'jellyfin.ass') ?? '') } : {}) })
      } catch (e) { console.warn('Jellyfin subtitles could not be read', (e as Error).message) }
    }
    if (found.length && !this.o.library.get(mediaId)?.subtitles.some((t) => t.origin === 'jellyfin')) await this.o.library.addTracks(mediaId, found)
  }

  /** The fonts inside a video, put into `dir`, and if need be its .ass subtitles as they are. */
  async styled(mediaId: string, dir: string, texts: boolean): Promise<{ texts: string[]; /** nothing failed on the way */ whole: boolean }> {
    const { source } = this.item(mediaId)
    const c = this.client()
    const jf = await c.json<JfItem>(`/Items/${source.itemId}?userId=${this.login!.userId}`)
    const file = jf.MediaSources?.find((s) => s.Id === source.sourceId)
    const at = `/Videos/${source.itemId}/${encodeURIComponent(source.sourceId)}`
    let whole = true
    for (const a of (file?.MediaAttachments ?? []).slice(0, 200)) {
      const ext = /\.(ttf|otf|ttc|otc)$/i.exec(a.FileName ?? '')?.[0].toLowerCase() ?? (/font|ttf|otf|sfnt/i.test(`${a.Codec} ${a.MimeType}`) ? '.ttf' : '')
      if (!ext) continue
      try {
        const res = await c.ok(`${at}/Attachments/${Number(a.Index)}`, { timeoutMs: 5 * 60_000 })
        await writeFile(join(dir, `${String(Number(a.Index)).padStart(4, '0')}${ext}`), Buffer.from(await res.arrayBuffer()))
      } catch (e) { whole = false; console.warn('A font on Jellyfin could not be read', (e as Error).message) }
    }
    const out: string[] = []
    if (texts) for (const s of (file?.MediaStreams ?? []).filter((x) => x.Type === 'Subtitle' && /^(ass|ssa)$/i.test(x.Codec ?? '')).slice(0, 16)) {
      try { out.push(withArial(decodeText(new Uint8Array(await (await c.ok(`${at}/Subtitles/${s.Index}/Stream.ass`, { timeoutMs: 10 * 60_000 })).arrayBuffer())))) } catch (e) { whole = false; console.warn('Jellyfin subtitles could not be read', (e as Error).message) }
    }
    return { texts: out, whole }
  }

  /** Fetches the sound that is heard while watching and turns it into what the pitch graph and Whisper read. */
  async prepare(mediaId: string, ctx: Pick<JobContext, 'signal' | 'update'>): Promise<JobOutcome> {
    const { item, source } = this.item(mediaId)
    if (!item.watchOnly) return { mediaId }
    const c = this.client()
    const several = source.audio && (await this.sounds(c, source)) > 1
    const dir = await this.o.library.workDir()
    try {
      const wav = join(dir, ANALYSIS_FILE)
      const convert = (from: string[], nth: number, onProgress?: (f: number) => void): Promise<void> => this.o.ffmpeg.exec([...from, '-map', `0:a:${nth}`, '-vn', '-sn', '-dn', '-af', 'aresample=16000:async=1:min_hard_comp=0.02:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-bitexact', '-rf64', 'never', '-f', 'wav', wav], { signal: ctx.signal, durationSec: item.durationSec, onProgress })
      // Asked for sound alone, Jellyfin ignores which one is wanted and picks for itself. Out of several, the right one is taken from the file here.
      if (several) await convert(['-http_proxy', '', '-i', await this.localUrl(mediaId)], source.audio!.nth, (f) => ctx.update({ progress: f }))
      else await convert(['-i', await this.onlySound(c, source, item.durationSec, dir, ctx)], 0)
      const sec = await ensureCanonicalWav(wav)
      // A connection that broke half way also ends the stream.
      if (sec < item.durationSec * 0.98 - 2) throw new UserError('The sound from Jellyfin stopped half way. Check the connection to the server and try again.')
      await this.o.library.putAnalysis(mediaId, wav)
      return { mediaId }
    } finally { await rm(dir, { recursive: true, force: true }) }
  }

  private hearing: Promise<unknown> = Promise.resolve()
  private far?: FarSound
  private farOf?: string
  /** Lets go of the sound that was fetched while watching. */
  private dropFar(): void { this.far?.close(); this.far = this.farOf = undefined }
  /**
   * The sound that comes along while watching. Out of a file with one sound, the server sends just that, made small: about 25 MB for an
   * hour's episode instead of the whole video once more. It always starts at the beginning, so it is kept until the video is left.
   * Undefined when there are several, because the server doesn't let anybody choose.
   */
  private async farSound(mediaId: string, source: Source): Promise<FarSound | undefined> {
    if (this.farOf === mediaId) return this.far
    this.dropFar()
    this.farOf = mediaId
    const c = this.client()
    if (source.audio && (await this.sounds(c, source)) > 1) return undefined
    const dir = await this.o.library.workDir()
    // The video was left meanwhile.
    if (this.farOf !== mediaId) { await rm(dir, { recursive: true, force: true }); return undefined }
    return (this.far = new FarSound(dir, async (signal) => (await c.ok(soundPath(source, 64_000, 1), { signal, timeoutMs: 0 })).body as unknown as AsyncIterable<Uint8Array>))
  }
  /**
   * A piece of the sound that is heard while watching, to hear how its words are read and when they are said. Where the server can't send
   * the sound alone, ffmpeg jumps to the place in the file, so only this stretch is read. One piece at a time.
   */
  sound(mediaId: string, from: number, sec: number): Promise<ArrayBuffer> {
    const { source } = this.item(mediaId)
    if (!Number.isFinite(from) || from < 0 || !(sec > 0 && sec <= 120)) throw new UserError('This part of the sound can’t be read.')
    const work = this.hearing.catch(() => {}).then(async () => {
      const dir = await this.o.library.workDir()
      try {
        const raw = join(dir, 'piece.raw')
        const far = await this.farSound(mediaId, source).catch(() => undefined)
        // After a jump far ahead it isn't that far yet. Then this minute is read from the file, and nobody has to wait.
        const here = far && (await far.reaches(from + sec, 2000))
        const input = here ? ['-ss', String(from), '-i', far.file, '-t', String(sec), '-map', '0:a:0'] : ['-http_proxy', '', '-ss', String(from), '-i', await this.localUrl(mediaId), '-t', String(sec), '-map', `0:a:${source.audio?.nth ?? 0}`]
        await this.o.ffmpeg.exec([...input, '-vn', '-sn', '-dn', '-af', 'aresample=16000:async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 's16le', raw], { signal: AbortSignal.timeout(45_000) })
        const b = await readFile(raw)
        return b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~1)) as ArrayBuffer
      } finally { await rm(dir, { recursive: true, force: true }) }
    })
    this.hearing = work
    return work
  }

  /** The one sound of a file, made small by the server. */
  private async onlySound(c: JellyfinClient, source: Source, durationSec: number, dir: string, ctx: Pick<JobContext, 'signal' | 'update'>): Promise<string> {
    const res = await c.ok(soundPath(source, 128_000, 2), { signal: ctx.signal, timeoutMs: 0 })
    const file = join(dir, 'sound.ogg')
    const parts: Uint8Array[] = []
    let size = 0
    const expected = Math.max(1, durationSec) * 16_000
    await writeFile(file, '')
    const flush = async (): Promise<void> => { await writeFile(file, Buffer.concat(parts.splice(0)), { flag: 'a' }) }
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (ctx.signal.aborted) throw new CancelledError()
      parts.push(part)
      size += part.length
      if (parts.reduce((n, p) => n + p.length, 0) > 1e6) { await flush(); ctx.update({ progress: Math.min(0.9, (size / expected) * 0.9) }) }
    }
    await flush()
    return file
  }
  private async sounds(c: JellyfinClient, source: Source): Promise<number> {
    const jf = await c.json<JfItem>(`/Items/${source.itemId}?userId=${this.login!.userId}`)
    return soundsIn(jf.MediaSources?.find((s) => s.Id === source.sourceId))
  }
  private checking = false
  /** Up to 1.10.1 the sound of a video with several could be the wrong one. What was fetched then is fetched again at the next practice. */
  async checkSounds(): Promise<void> {
    if (this.checking || !this.login || !this.o.enabled()) return
    this.checking = true
    try {
      const c = this.client()
      for (const { id, source } of this.o.library.uncheckedSounds(this.login.serverId)) {
        try {
          if (source.audio && (await this.sounds(c, source)) > 1) await this.o.library.dropSound(id)
          else await this.o.library.soundIsRight(id)
        } catch (e) { console.warn('The sound of a Jellyfin video could not be checked', (e as Error).message) }
      }
    } finally { this.checking = false }
  }

  /** Keeps "Continue watching" on the server right, and lets it stop converting when nobody watches. */
  async report(mediaId: string, r: JellyfinReport): Promise<void> {
    if (!this.login || !this.o.enabled()) return
    const { source } = this.item(mediaId)
    if (r.event === 'stop' && this.farOf === mediaId) this.dropFar()
    const session = this.sessions.get(mediaId)
    const body = {
      ItemId: source.itemId, MediaSourceId: source.sourceId, PositionTicks: Math.round(Math.max(0, Number(r.at) || 0) * TICKS), IsPaused: !!r.paused, CanSeek: true,
      PlayMethod: source.streaming === 'direct' ? 'DirectPlay' : 'Transcode', ...(session ? { PlaySessionId: session } : {}),
    }
    const path = r.event === 'start' ? '/Sessions/Playing' : r.event === 'stop' ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress'
    const c = this.client()
    await c.ok(path, { method: 'POST', body }).catch((e: unknown) => console.warn('Jellyfin was not told the position', (e as Error).message))
    if (r.event === 'stop' && session) {
      this.sessions.delete(mediaId)
      await c.raw(`/Videos/ActiveEncodings?deviceId=${this.saved.deviceId}&playSessionId=${encodeURIComponent(session)}`, { method: 'DELETE', timeoutMs: 5000 }).catch(() => undefined)
    }
  }

  // ───────── playing ─────────
  /** Answers media://jellyfin/…: pictures, files and streams, for the page, without telling it the token. */
  async serve(parts: string[], query: string, range: string | null, signal: AbortSignal, head: boolean): Promise<Response> {
    const [what, id, ...rest] = parts
    const c = this.client()
    if (what === 'image' && isJfId(id)) {
      const res = await c.ok(`/Items/${id}/Images/Primary?maxHeight=420&quality=85`, { signal })
      const type = res.headers.get('content-type')?.split(';')[0] ?? ''
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) return new Response(null, { status: 404 })
      return new Response(res.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' } })
    }
    const { source } = this.item(id)
    if (what === 'file') return this.file(c, source, range, signal, head)
    if (what !== 'hls') return new Response(null, { status: 404 })
    const path = rest.join('/')
    if (path === 'master.m3u8') return this.playlist(await this.startStream(c, id, source), c, signal)
    // Only this one video, and only what a playlist of Jellyfin points to
    if (!/^(main\.m3u8|hls1\/[\w-]+\/[\w-]+\.(ts|mp4|m4s))$/.test(path)) return new Response(null, { status: 404 })
    const url = `/videos/${source.itemId}/${path}${query}`
    if (path.endsWith('.m3u8')) return this.playlist(url, c, signal)
    const res = await c.ok(url, { signal, timeoutMs: 60_000 })
    return new Response(res.body, { headers: { 'Content-Type': path.endsWith('.ts') ? 'video/mp2t' : 'video/mp4' } })
  }
  private async startStream(c: JellyfinClient, mediaId: string, source: Source): Promise<string> {
    const info = await c.json<{ PlaySessionId?: string; MediaSources?: JfSource[] }>(`/Items/${source.itemId}/PlaybackInfo`, { method: 'POST', body: {
      UserId: this.login!.userId, MediaSourceId: source.sourceId, AudioStreamIndex: source.audio?.index, SubtitleStreamIndex: -1, MaxStreamingBitrate: PROFILE.MaxStreamingBitrate,
      EnableDirectPlay: false, EnableDirectStream: false, EnableTranscoding: true, AllowVideoStreamCopy: true, AllowAudioStreamCopy: true, DeviceProfile: PROFILE,
    } })
    const url = info.MediaSources?.[0]?.TranscodingUrl
    if (!url?.startsWith('/')) throw new UserError('Jellyfin can’t convert this video for Yokuyo. Your account may not be allowed to; the owner of the server can change that.')
    if (info.PlaySessionId) this.sessions.set(mediaId, info.PlaySessionId)
    return withoutKey(url)
  }
  private async playlist(url: string, c: JellyfinClient, signal: AbortSignal): Promise<Response> {
    const text = withoutKey(await (await c.ok(url, { signal, timeoutMs: 60_000 })).text())
    return new Response(text, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' } })
  }
  /** The file in pieces, asked for only as fast as they are played, so that a film never piles up in memory. */
  private async file(c: JellyfinClient, source: Source, range: string | null, signal: AbortSignal, head: boolean): Promise<Response> {
    const path = `/Videos/${source.itemId}/stream?static=true&mediaSourceId=${encodeURIComponent(source.sourceId)}`
    const piece = async (from: number, to: number): Promise<Response> => c.ok(path, { headers: { Range: `bytes=${from}-${to}` }, signal, timeoutMs: 60_000 })
    const probe = await piece(0, 0)
    const total = Number(/\/(\d+)$/.exec(probe.headers.get('content-range') ?? '')?.[1])
    const type = probe.headers.get('content-type') ?? 'video/mp4'
    await probe.body?.cancel().catch(() => undefined)
    if (!total) throw new UserError('Jellyfin can’t send this file in parts, so it can’t be played.')
    const want = parseRange(range, total)
    if (want === null) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
    let at = want?.start ?? 0
    const end = want?.end ?? total - 1
    const headers = { 'Content-Type': /quicktime|x-m4v/.test(type) ? 'video/mp4' : type, 'Content-Length': String(end - at + 1), 'Accept-Ranges': 'bytes', ...(want ? { 'Content-Range': `bytes ${at}-${end}/${total}` } : {}) }
    const body = head ? null : new ReadableStream<Uint8Array>({
      async pull(ctl) {
        try {
          if (at > end) return ctl.close()
          const bytes = new Uint8Array(await (await piece(at, Math.min(end, at + CHUNK - 1))).arrayBuffer())
          if (!bytes.length) return ctl.close()
          at += bytes.length
          ctl.enqueue(bytes)
          if (at > end) ctl.close()
        } catch (e) { if (!isCancelled(e)) ctl.error(e) }
      },
    }, { highWaterMark: 1 })
    return new Response(body, { status: want ? 206 : 200, headers })
  }

  /**
   * An address on this computer from which ffmpeg can read the file, for the sound and picture of an Anki card.
   * Programs show their arguments to everybody on the computer, so they never get the token.
   */
  async localUrl(mediaId: string): Promise<string> {
    this.item(mediaId)
    const loop = (this.loop ??= await new Promise<NonNullable<Jellyfin['loop']>>((resolve, reject) => {
      const secret = randomBytes(24).toString('hex')
      const server = createServer((req, res) => {
        const [, key, id] = (req.url ?? '').split('/')
        if (key !== secret || (req.method !== 'GET' && req.method !== 'HEAD')) return void res.writeHead(404).end()
        const abort = new AbortController()
        res.on('close', () => abort.abort())
        void (async () => {
          const { source } = this.item(id)
          const r = await this.file(this.client(), source, req.headers.range ?? null, abort.signal, req.method === 'HEAD')
          res.writeHead(r.status, Object.fromEntries(r.headers))
          if (r.body) for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) if (!res.write(part)) await new Promise<void>((ok) => { res.once('drain', ok); res.once('close', ok) })
          res.end()
        })().catch(() => { if (!res.headersSent) res.writeHead(502); res.end() })
      })
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, secret, port: (server.address() as AddressInfo).port }) })
    }))
    return `http://127.0.0.1:${loop.port}/${loop.secret}/${mediaId}`
  }
  close(): void {
    this.dropFar()
    this.quickStop()
    this.loop?.server.close()
  }
}
