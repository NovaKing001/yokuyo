import type { JellyfinEntry } from '@shared/types'
import { UserError, isCancelled } from '../errors'

/** Jellyfin counts time in steps of 100 nanoseconds. */
export const TICKS = 1e7
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
export interface Login { url: string; token: string; userId: string; user: string; serverId: string; server: string }

export interface JfStream { Index: number; Type: string; Codec?: string; Language?: string; Title?: string; DisplayTitle?: string; IsExternal?: boolean; IsDefault?: boolean; IsForced?: boolean; IsTextSubtitleStream?: boolean; BitDepth?: number }
export interface JfSource { Id: string; Name?: string; Container?: string; MediaStreams?: JfStream[]; MediaAttachments?: { Index: number; Codec?: string; FileName?: string; MimeType?: string }[]; TranscodingUrl?: string }
export interface JfItem {
  Id: string; Name?: string; OriginalTitle?: string; ProviderIds?: Record<string, string>; Type?: string; IsFolder?: boolean; MediaType?: string; SeriesName?: string; SeriesId?: string; SeriesPrimaryImageTag?: string
  IndexNumber?: number; ParentIndexNumber?: number; ProductionYear?: number; RunTimeTicks?: number; ChildCount?: number; CollectionType?: string
  ImageTags?: Record<string, string>; UserData?: { PlaybackPositionTicks?: number; PlayedPercentage?: number; Played?: boolean; UnplayedItemCount?: number }; MediaSources?: JfSource[]
}

export const isJfId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/i.test(v)

/** The addresses to try for what somebody typed: with or without http, and copied from the browser. */
export function serverAddresses(typed: string): string[] {
  const text = String(typed).trim()
  const out: string[] = []
  for (const candidate of /^https?:\/\//i.test(text) ? [text] : [`http://${text}`, `https://${text}`]) {
    try {
      const u = new URL(candidate)
      if (!u.hostname || u.username || u.password || /\s/.test(text)) continue
      out.push(`${u.origin}${u.pathname.replace(/\/web(\/.*)?$/i, '').replace(/\/+$/, '')}`)
    } catch { /* not an address */ }
  }
  return out
}

const quoted = (s: string): string => encodeURIComponent(s).slice(0, 100)
/** Jellyfin knows a signed-in program by this header. The token travels only here, never in an address. */
export function authHeader(o: { deviceId: string; version: string; token?: string }): string {
  const parts = { Client: 'Yokuyo', Device: 'Computer', DeviceId: o.deviceId, Version: o.version, ...(o.token ? { Token: o.token } : {}) }
  return `MediaBrowser ${Object.entries(parts).map(([k, v]) => `${k}="${quoted(v)}"`).join(', ')}`
}

/** Playlists carry the key of the server in every address. The page gets them without it. */
export const withoutKey = (playlist: string): string => playlist.replace(/([?&])(?:ApiKey|api_key)=[^&\s"]*(&?)/gi, (_all, before: string, more: string) => (more ? before : ''))

const DIRECT: [RegExp, Set<string>, Set<string>][] = [
  [/^(mp4|m4v|mov)$/, new Set(['h264', 'vp9', 'av1']), new Set(['aac', 'mp3', 'opus', 'flac'])],
  [/^webm$/, new Set(['vp8', 'vp9', 'av1']), new Set(['opus', 'vorbis'])],
]
const foreign = /comment|description|解説|副音声/i

/** How this file has to be played, with the Japanese sound. */
export function planStream(source: JfSource): { streaming: 'direct' | 'hls'; audio?: { index: number; nth: number } } {
  const streams = source.MediaStreams ?? []
  const own = streams.filter((s) => s.Type === 'Audio' && !s.IsExternal)
  const pool = own.filter((s) => !foreign.test(s.Title ?? '')).length ? own.filter((s) => !foreign.test(s.Title ?? '')) : own
  const audio = pool.find((s) => /^ja|^jpn/i.test(s.Language ?? '')) ?? pool.find((s) => /japan|日本/i.test(s.Title ?? '')) ?? pool.find((s) => s.IsDefault) ?? pool[0]
  const nth = audio ? own.indexOf(audio) : 0
  const video = streams.find((s) => s.Type === 'Video')
  const containers = (source.Container ?? '').toLowerCase().split(',')
  const direct = DIRECT.some(([box, v, a]) => containers.some((c) => box.test(c)) && !!video && v.has(video.Codec?.toLowerCase() ?? '') && !(video.Codec === 'h264' && (video.BitDepth ?? 8) > 8)
    && (!audio || (nth === 0 && a.has(audio.Codec?.toLowerCase() ?? ''))))
  return { streaming: direct ? 'direct' : 'hls', ...(audio ? { audio: { index: audio.Index, nth } } : {}) }
}

/** How many sounds there are to choose from. A file that is not known any more counts as several, which is the careful way. */
export const soundsIn = (source?: JfSource): number => source?.MediaStreams?.filter((s) => s.Type === 'Audio').length ?? 2

/** What Yokuyo's player takes when the file can't be played as it is. */
export const PROFILE = {
  MaxStreamingBitrate: 40_000_000,
  DirectPlayProfiles: [],
  TranscodingProfiles: [{ Type: 'Video', Container: 'ts', Protocol: 'hls', VideoCodec: 'h264', AudioCodec: 'aac', Context: 'Streaming', MaxAudioChannels: '2', MinSegments: 1, BreakOnNonKeyFrames: true }],
  CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [
    { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
    { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
  ] }],
  SubtitleProfiles: [],
}

const two = (n: number): string => String(n).padStart(2, '0')
/** As it stands in Yokuyo's library: Morning Walk S01E02, The Station */
export function titleOf(i: JfItem): string {
  const name = i.Name?.trim() || 'Untitled'
  if (i.Type !== 'Episode' || !i.SeriesName) return name
  const no = i.IndexNumber === undefined ? '' : ` ${i.ParentIndexNumber === undefined ? '' : `S${two(i.ParentIndexNumber)}`}E${two(i.IndexNumber)}`
  return `${i.SeriesName}${no}${name.startsWith(i.SeriesName) ? '' : `, ${name}`}`
}
const minutes = (ticks: number): string => `${Math.max(1, Math.round(ticks / TICKS / 60))} min`

/** One tile on the page. */
export function entryOf(i: JfItem, inSeason = false): JellyfinEntry {
  const playable = !i.IsFolder && (i.MediaType === 'Video' || i.MediaType === 'Audio')
  const tag = i.ImageTags?.Primary
  const left = i.UserData?.UnplayedItemCount
  const episode = i.Type === 'Episode'
  const no = episode && i.IndexNumber !== undefined ? (inSeason ? `Episode ${i.IndexNumber}` : `S${two(i.ParentIndexNumber ?? 1)}E${two(i.IndexNumber)}`) : ''
  const about = [no, !episode && i.ProductionYear ? String(i.ProductionYear) : '', playable && i.RunTimeTicks ? minutes(i.RunTimeTicks) : '', !playable && left ? `${left} not watched` : ''].filter(Boolean).join(', ')
  const at = i.UserData?.PlaybackPositionTicks ?? 0
  return {
    id: i.Id, title: episode && !inSeason && i.SeriesName ? i.SeriesName : i.Name ?? 'Untitled', about,
    kind: playable ? 'media' : 'folder', wide: episode || i.Type === 'CollectionFolder' || i.Type === 'UserView',
    ...(tag ? { imageUrl: `media://jellyfin/image/${i.Id}/${encodeURIComponent(tag)}` } : i.SeriesId && i.SeriesPrimaryImageTag ? { imageUrl: `media://jellyfin/image/${i.SeriesId}/${encodeURIComponent(i.SeriesPrimaryImageTag)}` } : {}),
    ...(at && i.RunTimeTicks ? { progress: Math.min(1, at / i.RunTimeTicks) } : {}), ...(i.UserData?.Played ? { watched: true } : {}),
  }
}

/** Calls to one server, with messages a person can use. */
export class JellyfinClient {
  constructor(private readonly fetch: Fetch, readonly url: string, private readonly auth: () => string, private readonly signedOut: () => void = () => undefined) {}

  /** Never follows a redirect: the token must not travel to another address. */
  async raw(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<Response> {
    const limit = init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined
    const signal = limit && init.signal ? AbortSignal.any([limit, init.signal]) : (limit ?? init.signal)
    try {
      return await this.fetch(`${this.url}${path}`, {
        method: init.method ?? 'GET', redirect: 'error', signal,
        headers: { Authorization: this.auth(), ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      })
    } catch (e) {
      if (init.signal?.aborted || (isCancelled(e) && !limit?.aborted)) throw e
      throw new UserError(`Your Jellyfin server isn't answering at ${this.url}. Check that it is running and that this computer can reach it.`, String(e))
    }
  }
  async ok(path: string, init: Parameters<JellyfinClient['raw']>[1] = {}): Promise<Response> {
    const res = await this.raw(path, { timeoutMs: 20_000, ...init })
    if (res.ok) return res
    await res.body?.cancel().catch(() => undefined)
    if (res.status === 401) {
      this.signedOut()
      throw new UserError('Jellyfin has signed Yokuyo out. Sign in again in Settings.')
    }
    if (res.status === 403) throw new UserError("Your Jellyfin account isn't allowed to do that. The owner of the server can change it.")
    if (res.status === 404) throw new UserError('Jellyfin no longer has this.')
    throw new UserError(`Jellyfin reported a problem (${res.status}). Try again, or look at the log of the server.`)
  }
  json = async <T>(path: string, init?: Parameters<JellyfinClient['raw']>[1]): Promise<T> => (await (await this.ok(path, init)).json()) as T
}
