import { normaliseLang } from '../subtitles/clean'

export interface VideoStream { index: number; codec: string; profile: string; width: number; height: number; cover: boolean; isDefault: boolean }
export interface AudioStream { index: number; codec: string; lang?: string; title?: string; isDefault: boolean; sampleRate: number }
export interface TextStream { index: number; codec: string; lang?: string; title?: string; forced: boolean }
export interface Attachment { index: number; codec: string; filename: string; mime: string }
export interface Probe {
  /** ffmpeg's demuxer names, e.g. ['mov','mp4','m4a',…] */
  containers: string[]
  durationSec?: number
  title?: string
  video: VideoStream[]
  audio: AudioStream[]
  subtitles: TextStream[]
  /** files that travel inside this one, such as fonts */
  attachments: Attachment[]
}

const TEXT_CODECS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'])

/** Reads what `ffmpeg -i file` prints about a file. ffprobe isn't bundled. */
export function parseProbe(stderr: string): Probe | null {
  const start = stderr.search(/^Input #0, /m)
  if (start < 0) return null
  const lines = stderr.slice(start).split(/\r?\n/)
  const probe: Probe = { containers: /^Input #0, (.+?), from /.exec(lines[0])?.[1].split(',') ?? [], video: [], audio: [], subtitles: [], attachments: [] }
  let current: { title?: string } | null = null
  let attached: Attachment | null = null
  for (const line of lines.slice(1)) {
    if (/^(Output #|Stream mapping|At least one output)/.test(line)) break
    const dur = /^\s+Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line)
    if (dur) {
      probe.durationSec = Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3])
      continue
    }
    const st = /^\s+Stream #0:(\d+)(?:\[0x[0-9a-f]+\])?(?:\(([^)]*)\))?: (Video|Audio|Subtitle|Data|Attachment): ([^\s,]+)(.*)$/.exec(line)
    if (st) {
      const index = Number(st[1])
      const lang = normaliseLang(st[2])
      const codec = st[4].toLowerCase()
      const rest = st[5]
      const isDefault = /\(default\)/.test(rest)
      current = null
      attached = null
      if (st[3] === 'Video') {
        const dims = /, (\d{2,5})x(\d{2,5})/.exec(rest)
        const v: VideoStream = {
          index, codec, profile: /^\s*\(([^)]+)\)/.exec(rest)?.[1] ?? '',
          width: Number(dims?.[1] ?? 0), height: Number(dims?.[2] ?? 0),
          cover: /\(attached pic\)/.test(rest), isDefault,
        }
        probe.video.push(v)
      } else if (st[3] === 'Audio') {
        const a: AudioStream = { index, codec, lang, isDefault, sampleRate: Number(/, (\d+) Hz/.exec(rest)?.[1] ?? 0) }
        probe.audio.push(a)
        current = a
      } else if (st[3] === 'Subtitle' && TEXT_CODECS.has(codec)) {
        const s: TextStream = { index, codec, lang, forced: /\(forced\)/.test(rest) }
        probe.subtitles.push(s)
        current = s
      } else if (st[3] === 'Attachment') probe.attachments.push((attached = { index, codec, filename: '', mime: '' }))
      continue
    }
    const about = attached && /^\s+(filename|mimetype)\s*: (.+)$/i.exec(line)
    if (about) attached![about[1].toLowerCase() === 'filename' ? 'filename' : 'mime'] = about[2].trim()
    const title = /^\s+title\s*: (.+)$/i.exec(line)
    if (title) {
      if (current) current.title ??= title[1].trim()
      else if (!probe.audio.length && !probe.video.length) probe.title ??= title[1].trim()
    }
  }
  return probe
}

export type Plan =
  /** Chromium plays the file as it is */
  | { copy: 'none' }
  | { copy: 'remux' | 'transcode'; ext: 'mp4' | 'webm' | 'm4a'; args: string[] }

const VIDEO_OK = new Set(['h264', 'vp8', 'vp9', 'av1'])
const MP4_AUDIO = new Set(['aac', 'mp3', 'opus', 'flac'])
// MP3 and bare AAC are missing on purpose: they have no index and Chromium only guesses positions in them,
// while the same stream inside MP4 seeks exactly
const CONTAINER_OK: [string, Set<string>, Set<string>][] = [
  ['mp4', new Set(['h264', 'vp9', 'av1']), MP4_AUDIO],
  ['webm', new Set(['vp8', 'vp9', 'av1']), new Set(['opus', 'vorbis'])],
  ['ogg', new Set(), new Set(['opus', 'vorbis', 'flac'])],
  ['wav', new Set(), new Set(['pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_u8'])],
  ['flac', new Set(), new Set(['flac'])],
]

/** Dual-audio releases put the dub first; here the Japanese track is the point. */
export function pickAudio(streams: AudioStream[]): AudioStream | undefined {
  const main = streams.filter((s) => !/comment|description|解説|副音声/i.test(s.title ?? ''))
  const pool = main.length ? main : streams
  return (
    pool.find((s) => s.lang?.startsWith('ja')) ??
    pool.find((s) => /japan|日本/i.test(s.title ?? '')) ??
    pool.find((s) => s.isDefault) ??
    pool[0]
  )
}

/** What it takes for the file to play and seek exactly in Chromium. `ext` tells .mkv from .webm. */
export function planPlayback(p: Probe, fileExt: string, wantVideo: boolean): Plan {
  const video = wantVideo ? p.video.find((v) => !v.cover) : undefined
  const audio = pickAudio(p.audio)
  const kind = p.containers.includes('matroska') || p.containers.includes('webm') ? (fileExt.toLowerCase() === '.webm' ? 'webm' : 'mkv') : p.containers.includes('mp4') ? 'mp4' : p.containers[0]
  const rule = CONTAINER_OK.find(([name]) => name === kind)
  const audioFirst = !audio || audio === p.audio[0]
  if (rule && audioFirst && (!video || rule[1].has(video.codec)) && (!audio || rule[2].has(audio.codec)) && (video || !p.video.some((v) => !v.cover))) {
    return { copy: 'none' }
  }

  const map = [...(video ? ['-map', `0:${video.index}`] : []), ...(audio ? ['-map', `0:${audio.index}`] : [])]
  const tail = ['-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1']
  const webm = video && (video.codec === 'vp8' || (['vp9', 'av1'].includes(video.codec) && audio?.codec === 'vorbis'))
  if (webm) {
    const keep = !audio || ['opus', 'vorbis'].includes(audio.codec)
    return { copy: keep ? 'remux' : 'transcode', ext: 'webm', args: [...map, '-c:v', 'copy', ...(audio ? (keep ? ['-c:a', 'copy'] : ['-c:a', 'libopus', '-b:a', '160k']) : []), ...tail] }
  }
  const keepVideo = !video || VIDEO_OK.has(video.codec)
  const keepAudio = !audio || MP4_AUDIO.has(audio.codec)
  return {
    copy: keepVideo && keepAudio ? 'remux' : 'transcode',
    ext: video ? 'mp4' : 'm4a',
    args: [
      ...map,
      ...(video
        ? keepVideo
          ? ['-c:v', 'copy']
          : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '60', '-vf', "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"]
        : []),
      ...(audio ? (keepAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', ...(audio.sampleRate > 48000 ? ['-ar', '48000'] : [])]) : []),
      '-strict', '-2', // flac and opus in mp4 on older ffmpeg builds
      ...tail,
      '-movflags', '+faststart',
      ...(video ? [] : ['-f', 'mp4']), // the m4a muxer refuses mp3 and opus
    ],
  }
}
