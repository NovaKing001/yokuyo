import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { Cue, DownloadRequest, MediaItem, SpokenBook } from '@shared/types'
import { UserError, isCancelled, plainMessage } from './errors'
import { findSidecars } from './files'
import { Library, readSubtitleFile, type NewSubtitle } from './library'
import type { Ffmpeg } from './media/ffmpeg'
import { ANALYSIS_FILE, adoptThumb, prepareMedia } from './media/prepare'
import { planPlayback } from './media/probe'
import { ensureCanonicalWav } from './media/wav'
import type { JobContext, JobOutcome } from './jobs'
import type { YoutubeClient } from './youtube/client'
import { checkUrl, videoIdOf } from './youtube/info'

export class Importer {
  constructor(private readonly library: Library, private readonly ff: Ffmpeg, private readonly youtube: YoutubeClient) {}

  private async withWorkDir<T>(job: (dir: string) => Promise<T>): Promise<T> {
    const dir = await this.library.workDir()
    try {
      return await job(dir)
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) // already renamed when all went well
    }
  }

  async importLocal(path: string, ctx: JobContext): Promise<JobOutcome> {
    const file = await stat(path).catch(() => null)
    if (!file?.isFile()) throw new UserError("That file can't be found anymore.", path)
    const known = this.library.findLocal(path) ?? (await this.library.relink(path, file.size))
    if (known) return { mediaId: known.id }
    ctx.update({ stage: 'preparing' })
    return this.withWorkDir(async (dir) => {
      const made = await prepareMedia(this.ff, path, dir, { signal: ctx.signal, onProgress: (progress) => ctx.update({ progress }) })
      const notes: string[] = []
      const subtitles: NewSubtitle[] = []
      const stem = basename(path, extname(path))
      for (const sub of await findSidecars(path)) {
        try {
          subtitles.push(await readSubtitleFile(sub, stem))
        } catch (e) {
          notes.push(plainMessage(e))
        }
      }
      subtitles.push(...made.subtitles.map((s) => ({ ...s, origin: 'local' as const })))
      ctx.signal.throwIfAborted()
      const item = await this.library.add(dir, {
        title: stem, kind: made.kind, durationSec: made.durationSec, mediaFile: made.mediaFile, thumbFile: made.thumbFile,
        source: { type: 'local', path, sizeBytes: file.size }, subtitles,
      })
      return { mediaId: item.id, notes }
    })
  }

  /** Gives an item its moved file back. It has to be the same recording, or the lines and grades would no longer fit. */
  async findAgain(item: MediaItem, path: string): Promise<MediaItem> {
    const file = await stat(path).catch(() => null)
    if (!file?.isFile()) throw new UserError("That file can't be found anymore.", path)
    const probe = await this.ff.probe(path)
    if (!probe.audio.length || Math.abs((probe.durationSec ?? item.durationSec) - item.durationSec) > 1) throw new UserError('This is another recording: it is not as long as the one that is missing.', path)
    if (planPlayback(probe, extname(path), item.kind === 'video').copy !== 'none') throw new UserError('Yokuyo can’t play this version of the recording as it is. Add it to the library as a new file instead.', path)
    return this.library.found(item.id, path, file.size)
  }

  async download(req: DownloadRequest, ctx: JobContext): Promise<JobOutcome> {
    const videoId = videoIdOf(checkUrl(req.url))
    const known = videoId && this.library.findYoutube(videoId, req.kind)
    if (known && !known.missing) {
      const missing = req.subtitles.filter((s) => !known.subtitles.some((t) => t.lang === s.lang && t.origin === (s.auto ? 'youtube-auto' : 'youtube')))
      if (!missing.length) return { mediaId: known.id }
      const { notes } = await this.fetchSubtitles(known, missing, ctx.signal).catch((e) => {
        if (isCancelled(e)) throw e
        return { notes: [plainMessage(e)] }
      })
      return { mediaId: known.id, notes }
    }
    return this.withWorkDir(async (dir) => {
      const dl = join(dir, 'download')
      await mkdir(dl)
      ctx.update({ stage: 'downloading' })
      const got = await this.youtube.download(req, dl, {
        signal: ctx.signal,
        onInstall: () => ctx.update({ stage: 'installing-tools', progress: undefined }),
        onProgress: (p) => ctx.update({ stage: 'downloading', ...p }),
      })
      const title = got.info.title ?? req.title ?? 'Untitled'
      ctx.update({ title, stage: 'preparing', progress: undefined, speed: undefined, eta: undefined })

      const subs = await this.youtube.subtitles(req.subtitles, dl, { infoJson: join(dl, 'media.info.json') }, ctx.signal)
      ctx.update({ progress: 0 })
      const made = await prepareMedia(this.ff, got.file, dir, { kind: req.kind, signal: ctx.signal, embeddedSubtitles: false, onProgress: (progress) => ctx.update({ progress }) })
      let mediaFile = made.mediaFile
      if (!mediaFile) {
        mediaFile = `media${extname(got.file).toLowerCase()}`
        await rename(got.file, join(dir, mediaFile))
      }
      const thumbFile = (got.cover && (await adoptThumb(this.ff, got.cover, dir, ctx.signal))) || made.thumbFile
      await rm(dl, { recursive: true, force: true })
      ctx.signal.throwIfAborted()
      const item = await this.library.add(dir, {
        title, kind: made.kind, durationSec: made.durationSec, mediaFile, thumbFile,
        source: { type: 'youtube', url: got.info.webpage_url ?? req.url, videoId: got.info.id ?? '', ...(got.info.channel ?? got.info.uploader ? { channel: got.info.channel ?? got.info.uploader } : {}) },
        subtitles: subs.subs.map((s) => ({ label: s.label, lang: s.lang, cues: s.cues, origin: s.auto ? 'youtube-auto' as const : 'youtube' as const })),
      })
      return { mediaId: item.id, notes: subs.notes }
    })
  }

  async fetchSubtitles(item: MediaItem, wanted: { lang: string; auto: boolean }[], signal?: AbortSignal): Promise<{ item: MediaItem; notes: string[] }> {
    if (item.source.type !== 'youtube') throw new UserError("This item didn't come from YouTube, so there is nowhere to fetch subtitles from.")
    const { url } = item.source
    return this.withWorkDir(async (dir) => {
      const { subs, notes } = await this.youtube.subtitles(wanted, dir, { url }, signal)
      if (!subs.length) throw new UserError(notes[0] ?? 'No subtitles were chosen.', notes.join('\n'))
      const updated = await this.library.addTracks(item.id, subs.map((s) => ({ label: s.label, lang: s.lang, cues: s.cues, origin: s.auto ? 'youtube-auto' : 'youtube' })), true)
      return { item: updated, notes }
    })
  }

  /** A typed sentence, or one of a book, said by the synthetic voice. */
  async addSpeech(text: string, style: number, speech: { wav: Buffer; cues: Cue[]; durationSec: number; accents: number[][] }, book?: Omit<SpokenBook, 'spoken'>): Promise<MediaItem> {
    const source = { type: 'voice' as const, text, style, accents: speech.accents, ...(book ? { book } : {}) }
    const known = this.library.findSaid(source)
    if (known) return known
    return this.withWorkDir(async (dir) => {
      const mediaFile = 'media.wav'
      await writeFile(join(dir, mediaFile), speech.wav)
      await prepareMedia(this.ff, join(dir, mediaFile), dir, { kind: 'audio', embeddedSubtitles: false })
      return this.library.add(dir, {
        title: text.replace(/\s+/g, ' ').slice(0, 80), kind: 'audio', source, durationSec: speech.durationSec, mediaFile,
        subtitles: [{ label: 'Japanese', lang: 'ja', origin: 'voice', cues: speech.cues }],
      })
    })
  }

  /** The lesson that comes with the app. */
  async seedSample(folder: string): Promise<void> {
    const lines = await readFile(join(folder, 'first-lines.json'), 'utf8').then((t) => JSON.parse(t) as { start: number; end: number; ja: string; en: string }[])
    await this.withWorkDir(async (dir) => {
      const wav = join(dir, ANALYSIS_FILE)
      await writeFile(wav, await readFile(join(folder, 'first-lines.wav'))) // copyFile can't read from the app archive
      const durationSec = await ensureCanonicalWav(wav)
      const cues = (key: 'ja' | 'en') => lines.map((l) => ({ id: `c${Math.round(l.start * 1000)}`, start: l.start, end: l.end, text: l[key] }))
      await this.library.add(dir, {
        title: 'First lines', kind: 'audio', source: { type: 'sample' }, durationSec, mediaFile: ANALYSIS_FILE,
        subtitles: [
          { label: 'Japanese', lang: 'ja', origin: 'sample', cues: cues('ja') },
          { label: 'English', lang: 'en', origin: 'sample', cues: cues('en') },
        ],
      })
    })
  }
}
