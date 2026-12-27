import type { DownloadRequest } from '@shared/types'

export const PROGRESS = 'YOKUYO_PROGRESS'
export const FORMATS = 'YOKUYO_FORMATS'

/** First yt-dlp release that knows --js-runtimes. */
const JS_RUNTIMES_SINCE = '2025.11.12'

export interface CommonOptions {
  version?: string
  /** a program that behaves like node */
  nodePath?: string
  cookiesFromBrowser?: string
  ffmpegPath?: string
}

const versionKey = (v: string): number[] => v.split('.').map(Number)
export function atLeast(version: string | undefined, wanted: string): boolean {
  if (!version || !/^\d{4}\.\d/.test(version)) return true // unknown builds are assumed to be recent
  const a = versionKey(version)
  const b = versionKey(wanted)
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]
  return true
}

export function commonArgs(o: CommonOptions): string[] {
  return [
    '--ignore-config', '--no-colors', '--encoding', 'utf-8',
    // YouTube's player code has to be run; deno stays enabled and is preferred when it is installed
    ...(o.nodePath && atLeast(o.version, JS_RUNTIMES_SINCE) ? ['--js-runtimes', `node:${o.nodePath}`] : []),
    ...(o.cookiesFromBrowser && /^[a-z]+([+:].*)?$/i.test(o.cookiesFromBrowser) ? ['--cookies-from-browser', o.cookiesFromBrowser] : []),
    ...(o.ffmpegPath ? ['--ffmpeg-location', o.ffmpegPath] : []),
    '--socket-timeout', '20',
  ]
}

export const probeArgs = (common: string[], url: string): string[] => [
  ...common, '-J', '--flat-playlist', '--no-playlist', '--playlist-end', '300', '--ignore-no-formats-error', '--', url,
]

/** Sorting instead of filtering: there is always an answer, H.264 and AAC win when they exist in that size. */
export function formatArgs(req: Pick<DownloadRequest, 'kind' | 'maxHeight'>): string[] {
  if (req.kind === 'audio') return ['-f', 'ba[ext=m4a]/ba[acodec^=opus]/ba/b']
  const h = Math.round(Math.min(4320, Math.max(144, req.maxHeight ?? 720)))
  return ['-f', 'bv*+ba/b', '-S', `res:${h},vcodec:h264,acodec:aac,fps:60`, '--merge-output-format', 'mp4/webm/mkv']
}

export const downloadArgs = (common: string[], req: DownloadRequest, url: string): string[] => [
  ...common,
  ...formatArgs(req),
  '--no-playlist', '--no-part', '--force-overwrites', '--no-mtime', '--no-simulate', '--newline', '--progress',
  '--retries', '5', '--fragment-retries', '5', '--concurrent-fragments', '4',
  '--match-filters', '!is_live',
  '--progress-template',
  `download:${PROGRESS} %(progress.status)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s %(info.format_id)s`,
  '--print', `before_dl:${FORMATS} %(requested_formats.:.filesize,requested_formats.:.filesize_approx)j %(requested_formats.:.format_id)j`,
  '--write-info-json', '--write-thumbnail',
  '-o', 'media.%(ext)s', '-o', 'infojson:media', '-o', 'thumbnail:cover.%(ext)s',
  '--', url,
]

/** Manual and automatic tracks need separate runs: with both on, yt-dlp prefers the manual one of the same language. */
export const subtitleArgs = (common: string[], langs: string[], auto: boolean, from: { infoJson: string } | { url: string }): string[] => [
  ...common,
  '--skip-download', '--ignore-errors', '--ignore-no-formats-error', '--no-playlist', '--no-simulate',
  auto ? '--write-auto-subs' : '--write-subs',
  '--sub-langs', langs.map((l) => l.replace(/[^\w-]/g, '\\$&')).join(','),
  '--sub-format', 'json3/vtt/ass/srt/best',
  '--sleep-subtitles', '1', '--retries', '3',
  '-o', `subtitle:${auto ? 'auto' : 'manual'}.%(ext)s`, '-o', 'media.%(ext)s',
  ...('infoJson' in from ? ['--load-info-json', from.infoJson] : ['--', from.url]),
]

export interface ProgressLine { finished: boolean; done?: number; total?: number; speed?: number; eta?: number; formatId: string }

export function parseProgress(line: string): ProgressLine | null {
  const at = line.indexOf(`${PROGRESS} `)
  if (at < 0) return null
  const [status, done, total, estimate, speed, eta, ...id] = line.slice(at + PROGRESS.length + 1).trim().split(' ')
  const num = (s: string | undefined): number | undefined => {
    const n = Number(s)
    return s && s !== 'NA' && s !== 'None' && Number.isFinite(n) ? n : undefined
  }
  return { finished: status === 'finished', done: num(done), total: num(total) ?? num(estimate), speed: num(speed), eta: num(eta), formatId: id.join(' ') }
}

/** One bar over the video and the audio file, which arrive one after the other. */
export class ProgressMeter {
  private sizes = new Map<string, number>()
  private done = new Map<string, number>()
  private best = 0

  formats(line: string): boolean {
    const at = line.indexOf(`${FORMATS} `)
    if (at < 0) return false
    const m = /(\[.*?\]|NA|null|\S+) (\[.*\]|NA|null)\s*$/.exec(line.slice(at + FORMATS.length + 1))
    try {
      const ids = JSON.parse(m![2]) as string[]
      const sizes = JSON.parse(m![1]) as (number | null)[]
      ids.forEach((id, i) => this.sizes.set(id, Number(sizes[i]) || 0))
    } catch {
      // single file, or sizes unknown
    }
    return true
  }

  update(p: ProgressLine): number | undefined {
    if (p.total) this.sizes.set(p.formatId, p.total)
    if (p.done !== undefined) this.done.set(p.formatId, p.finished && p.total ? p.total : p.done)
    let total = 0
    let done = 0
    let known = true
    for (const [id, size] of this.sizes) {
      if (!size) known = false
      total += size
      done += this.done.get(id) ?? 0
    }
    if (!total || !known) return p.total && p.done !== undefined && this.sizes.size < 2 ? p.done / p.total : undefined
    this.best = Math.max(this.best, Math.min(1, done / total)) // estimates wobble; the bar doesn't
    return this.best
  }
}

export function formatSpeed(bytesPerSec: number | undefined): string | undefined {
  if (!bytesPerSec) return undefined
  return bytesPerSec >= 1e6 ? `${(bytesPerSec / 1e6).toFixed(1)} MB/s` : `${Math.max(1, Math.round(bytesPerSec / 1e3))} kB/s`
}
export function formatEta(sec: number | undefined): string | undefined {
  if (sec === undefined || sec < 0) return undefined
  const s = Math.round(sec)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}
