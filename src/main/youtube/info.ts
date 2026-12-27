import type { ProbeResult, RemoteSubtitle } from '@shared/types'
import { UserError } from '../errors'
import { langLabel } from '../subtitles/clean'

/** The parts of yt-dlp's info JSON that are used here. */
export interface YtInfo {
  _type?: string
  id?: string
  title?: string
  channel?: string
  uploader?: string
  duration?: number
  thumbnail?: string
  thumbnails?: { url?: string; width?: number; height?: number }[]
  webpage_url?: string
  original_url?: string
  url?: string
  language?: string | null
  live_status?: string
  is_live?: boolean
  formats?: { vcodec?: string; acodec?: string; width?: number | null; height?: number | null; language?: string | null; language_preference?: number }[]
  width?: number
  height?: number
  subtitles?: Record<string, { ext?: string; name?: string }[]>
  automatic_captions?: Record<string, { ext?: string; name?: string }[]>
  entries?: (YtInfo | null)[]
  extractor_key?: string
  ie_key?: string
}

const base = (lang: string): string => lang.toLowerCase().split(/[-_]/)[0]

/** yt-dlp's key for the automatic captions of what is really spoken; it lists hundreds of machine translations too. */
export function originalAutoLang(info: YtInfo): string | undefined {
  const keys = Object.keys(info.automatic_captions ?? {})
  const marked = keys.find((k) => k.endsWith('-orig'))
  if (marked) return marked.slice(0, -5)
  const spoken = info.language ?? info.formats?.find((f) => f.language && (f.language_preference ?? 0) >= 10)?.language
  if (!spoken) return undefined
  return keys.find((k) => k === spoken) ?? keys.find((k) => base(k) === base(spoken) && !/-/.test(k))
}

export function remoteSubtitles(info: YtInfo): RemoteSubtitle[] {
  const manual = Object.keys(info.subtitles ?? {}).filter((l) => l !== 'live_chat')
  const auto = info.automatic_captions ?? {}
  const label = (lang: string, name?: string): string => {
    const known = langLabel(lang)
    return known === lang && name ? name : known
  }
  const subs: RemoteSubtitle[] = manual.map((lang) => ({ lang, label: label(lang, info.subtitles![lang]?.[0]?.name), auto: false }))

  const original = originalAutoLang(info)
  if (original) subs.push({ lang: original, label: `${label(original)} (automatic)`, auto: true })
  if (!manual.some((l) => base(l) === 'en') && (!original || base(original) !== 'en')) {
    // 'en' translates the speech; 'en-ja' translates the uploaded Japanese subtitles, which is better
    const english = Object.keys(auto).find((k) => /^en-ja/.test(k)) ?? (auto.en ? 'en' : undefined)
    if (english) subs.push({ lang: english, label: 'English (automatic translation)', auto: true })
  }
  const rank = (s: RemoteSubtitle): number => (base(s.lang) === 'ja' ? 0 : base(s.lang) === 'en' ? 1 : 2) * 2 + (s.auto ? 1 : 0)
  return subs.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
}

/** Short side of the picture, so that a vertical Short says 1080 like every other video. */
export function heightsOf(info: YtInfo): number[] {
  const sizes = (info.formats ?? [])
    .filter((f) => f.vcodec !== 'none' && f.height)
    .map((f) => (f.width ? Math.min(f.width, f.height!) : f.height!))
  if (!sizes.length && info.height) sizes.push(info.width ? Math.min(info.width, info.height) : info.height)
  return [...new Set(sizes)].filter((h) => h >= 144).sort((a, b) => b - a)
}

export function assertDownloadable(info: YtInfo): void {
  if (info.is_live || info.live_status === 'is_live') throw new UserError('This is live right now. It can be downloaded after the stream has ended.')
  if (info.live_status === 'is_upcoming') throw new UserError("This video hasn't started yet. Try again after it has been shown.")
}

function flatten(entries: (YtInfo | null)[] | undefined, depth = 0): YtInfo[] {
  return (entries ?? []).flatMap((e) => (!e ? [] : e.entries && depth < 3 ? flatten(e.entries, depth + 1) : [e]))
}

export function playlistOf(info: YtInfo): NonNullable<ProbeResult['playlist']> {
  return {
    title: info.title ?? 'Playlist',
    entries: flatten(info.entries)
      .filter((e) => (e.url ?? e.webpage_url) && !/^\[(Private|Deleted) video\]$/.test(e.title ?? '') && !/Tab$|Playlist$/.test(e.ie_key ?? ''))
      .map((e) => ({ url: (e.webpage_url ?? e.url)!, title: e.title ?? e.id ?? 'Untitled', ...(e.duration ? { durationSec: e.duration } : {}) })),
  }
}

const biggestThumb = (info: YtInfo): string | undefined =>
  info.thumbnail ?? info.thumbnails?.filter((t) => t.url).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url

export function toProbeResult(info: YtInfo, url: string): ProbeResult {
  if (info._type === 'playlist' || info.entries) {
    const playlist = playlistOf(info)
    if (!playlist.entries.length) throw new UserError('There are no videos in this playlist that can be downloaded.')
    return { url, videoId: info.id ?? '', title: playlist.title, channel: info.channel ?? info.uploader, durationSec: 0, thumbnail: biggestThumb(info), heights: [], subtitles: [], playlist }
  }
  assertDownloadable(info)
  return {
    url: info.webpage_url ?? url,
    videoId: info.id ?? '',
    title: info.title ?? 'Untitled',
    channel: info.channel ?? info.uploader,
    durationSec: info.duration ?? 0,
    thumbnail: biggestThumb(info),
    heights: heightsOf(info),
    subtitles: remoteSubtitles(info),
  }
}

/** http(s) only; a missing scheme is filled in because people paste "youtu.be/…". */
export function checkUrl(input: string): string {
  const text = String(input ?? '').trim()
  const full = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[\w.-]+\.[a-z]{2,}:\d+/i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(full)
  } catch {
    throw new UserError("That isn't a web address. Copy the link from YouTube's share button or the address bar.")
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !/[.:]|^localhost$/.test(url.hostname) || /\s/.test(text)) {
    throw new UserError("That isn't a web address. Copy the link from YouTube's share button or the address bar.")
  }
  return url.href
}

/** The list a watch link belongs to. Endless "mix" lists (RD…) and private ones are left out. */
export function playlistUrl(url: string): string | undefined {
  const u = new URL(url)
  if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname) || u.pathname === '/playlist') return undefined
  const list = u.searchParams.get('list')
  return list && /^[\w-]+$/.test(list) && !/^(RD|UL|LL|WL|LM)/.test(list) ? `https://www.youtube.com/playlist?list=${list}` : undefined
}

export function videoIdOf(url: string): string | undefined {
  const u = new URL(url)
  const id = /(^|\.)youtu\.be$/.test(u.hostname)
    ? u.pathname.slice(1)
    : /(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)
      ? (u.searchParams.get('v') ?? /^\/(?:shorts|live|embed|v)\/([\w-]+)/.exec(u.pathname)?.[1])
      : undefined
  return id && /^[\w-]{11}$/.test(id) ? id : undefined
}
