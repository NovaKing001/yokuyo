import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { move } from '../move'
import type { Cue, MediaKind } from '@shared/types'
import { UserError, isCancelled } from '../errors'
import { guessLang, langLabel, readSubtitles, styledText } from '../subtitles'
import type { Ffmpeg } from './ffmpeg'
import { pickAudio, planPlayback, type Probe } from './probe'
import { ensureCanonicalWav } from './wav'

export interface PreparedSubtitle { label: string; lang: string; cues: Cue[]; /** the file as it was, when it has a look of its own */ styled?: string }
export interface Prepared {
  kind: MediaKind
  /** file name inside dir when a playable copy was made */
  mediaFile?: string
  thumbFile?: string
  durationSec: number
  title?: string
  subtitles: PreparedSubtitle[]
}
export const ANALYSIS_FILE = 'analysis.wav'
export const THUMB_FILE = 'thumb.jpg'

/**
 * Makes everything the app needs from one media file, in `dir`.
 * The source file is only ever read.
 */
export async function prepareMedia(
  ff: Ffmpeg,
  source: string,
  dir: string,
  opts: { kind?: MediaKind; signal?: AbortSignal; onProgress?: (f: number) => void; embeddedSubtitles?: boolean } = {},
): Promise<Prepared> {
  const { signal } = opts
  const probe = await ff.probe(source, signal)
  const audio = pickAudio(probe.audio)
  if (!audio) throw new UserError('There is no sound in this file, so there is nothing to practice with.')
  const hasVideo = probe.video.some((v) => !v.cover)
  const kind: MediaKind = opts.kind === 'audio' || !hasVideo ? 'audio' : 'video'
  const plan = planPlayback(probe, extname(source), kind === 'video')

  // progress: the copy and the analysis audio are the long parts
  const heavy = plan.copy === 'transcode' ? 0.85 : plan.copy === 'remux' ? 0.4 : 0
  const step = (from: number, to: number) => (f: number) => opts.onProgress?.(from + (to - from) * f)

  let playable = source
  let mediaFile: string | undefined
  if (plan.copy !== 'none') {
    mediaFile = `media.${plan.ext}`
    playable = join(dir, mediaFile)
    await ff.exec(['-fflags', '+genpts', '-i', source, ...plan.args, playable], { signal, durationSec: probe.durationSec, onProgress: step(0, heavy) })
  }

  const wav = join(dir, ANALYSIS_FILE)
  // first_pts=0 and async keep sample n at media time n/16000, also when sound starts late or has holes
  await ff.exec(
    [
      '-i', playable, '-map', plan.copy === 'none' ? `0:${audio.index}` : '0:a:0', '-vn', '-sn', '-dn',
      '-af', 'aresample=16000:async=1:min_hard_comp=0.02:first_pts=0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
      '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-bitexact', '-rf64', 'never', '-f', 'wav', wav,
    ],
    { signal, durationSec: probe.durationSec, onProgress: step(heavy, 0.93) },
  )
  const wavSec = await ensureCanonicalWav(wav)
  if (wavSec < 0.2) throw new UserError('The sound in this file is empty.')
  const durationSec = probe.durationSec ?? wavSec

  const thumbFile = await makeThumb(ff, probe, source, dir, kind, durationSec, signal)
  opts.onProgress?.(0.96)
  const subtitles = opts.embeddedSubtitles === false ? [] : await extractSubtitles(ff, probe, source, dir, signal)
  opts.onProgress?.(1)
  return { kind, mediaFile, thumbFile, durationSec, title: probe.title, subtitles }
}

async function makeThumb(ff: Ffmpeg, probe: Probe, source: string, dir: string, kind: MediaKind, durationSec: number, signal?: AbortSignal): Promise<string | undefined> {
  const out = join(dir, THUMB_FILE)
  const video = kind === 'video' ? probe.video.find((v) => !v.cover) : undefined
  const cover = probe.video.find((v) => v.cover) ?? (kind === 'audio' ? probe.video[0] : undefined)
  const still = (extra: string[], stream: number, filter: string): string[] =>
    [...extra, '-i', source, '-map', `0:${stream}`, '-frames:v', '1', '-vf', filter, '-q:v', '4', '-pix_fmt', 'yuvj420p', '-f', 'image2', '-update', '1', out]
  const fit = "scale=w='min(640,iw)':h=-2"
  const tries = [
    ...(video ? [still(['-ss', String(durationSec * 0.1)], video.index, `thumbnail=60,${fit}`), still([], video.index, fit)] : []),
    ...(!video && cover ? [still([], cover.index, fit)] : []),
  ]
  for (const args of tries) {
    try {
      await ff.exec(args, { signal })
      if ((await stat(out)).size > 0) return THUMB_FILE
    } catch (e) {
      if (isCancelled(e)) throw e
    }
  }
  return undefined
}

async function extractSubtitles(ff: Ffmpeg, probe: Probe, source: string, dir: string, signal?: AbortSignal): Promise<PreparedSubtitle[]> {
  const rank = (l?: string): number => (l?.startsWith('ja') ? 0 : l?.startsWith('en') ? 1 : l ? 3 : 2)
  const streams = [...probe.subtitles].sort((a, b) => rank(a.lang) - rank(b.lang)).slice(0, 12)
  if (!streams.length) return []
  const files = streams.map((s) => ({ s, ass: s.codec === 'ass' || s.codec === 'ssa', path: '' }))
  files.forEach((f) => (f.path = join(dir, `embedded-${f.s.index}.${f.ass ? 'ass' : 'srt'}`)))
  try {
    await ff.exec(['-i', source, ...files.flatMap((f) => ['-map', `0:${f.s.index}`, '-c:s', f.ass ? 'ass' : 'srt', f.path])], { signal })
  } catch (e) {
    if (isCancelled(e)) throw e // otherwise use whatever was written
  }
  const out: PreparedSubtitle[] = []
  for (const f of files) {
    try {
      const bytes = await readFile(f.path)
      const cues = readSubtitles(bytes, f.path)
      if (cues.length) {
        const heard = guessLang(cues.map((c) => c.text))
        // files often carry a wrong tag, but kana doesn't lie
        const lang = heard === 'ja' ? 'ja' : (f.s.lang ?? heard)
        const what = f.s.title ?? (f.s.forced ? 'embedded, forced' : 'embedded')
        out.push({ label: lang === 'und' ? what : `${langLabel(lang)} (${what})`, lang, cues, ...(f.ass ? { styled: styledText(bytes, f.path) } : {}) })
      }
    } catch {
      // a damaged or empty stream
    }
    await rm(f.path, { force: true })
  }
  return out
}

/** Puts a remote thumbnail in place as a plain JPEG. */
export async function adoptThumb(ff: Ffmpeg, image: string, dir: string, signal?: AbortSignal): Promise<string | undefined> {
  const out = join(dir, THUMB_FILE)
  const tmp = join(dir, 'thumb-new.jpg')
  try {
    await ff.exec(['-i', image, '-frames:v', '1', '-vf', "scale=w='min(640,iw)':h=-2", '-q:v', '4', '-pix_fmt', 'yuvj420p', '-f', 'image2', '-update', '1', tmp], { signal })
    await move(tmp, out)
    return THUMB_FILE
  } catch (e) {
    await rm(tmp, { force: true })
    if (isCancelled(e)) throw e
    return undefined
  }
}

export const writeCues = (path: string, cues: Cue[]): Promise<void> => writeFile(path, JSON.stringify(cues))
