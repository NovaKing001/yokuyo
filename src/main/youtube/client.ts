import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { Cue, DownloadRequest, ProbeResult, Settings } from '@shared/types'
import { UserError, isCancelled } from '../errors'
import { cleanEnv, run, type RunOptions, type RunResult } from '../proc'
import { readSubtitles } from '../subtitles'
import { langLabel } from '../subtitles/clean'
import type { Tools } from '../tools'
import { FORMATS, ProgressMeter, commonArgs, downloadArgs, formatEta, formatSpeed, parseProgress, probeArgs, subtitleArgs } from './args'
import { checkUrl, originalAutoLang, playlistOf, playlistUrl, toProbeResult, type YtInfo } from './info'
import { YtdlpError } from './messages'

export interface FetchedSubtitle { lang: string; auto: boolean; label: string; cues: Cue[] }
export interface Progress { progress?: number; speed?: string; eta?: string }

export class YoutubeClient {
  constructor(
    private readonly tools: Tools,
    private readonly settings: () => Settings,
    /** data: URL for a remote picture, so the page never has to load from other sites */
    private readonly inlineImage: (url: string) => Promise<string | undefined>,
  ) {}

  private async exec(build: (common: string[]) => string[], opts: RunOptions = {}, onInstall?: () => void): Promise<RunResult> {
    const y = await this.tools.ytdlp(opts.signal, onInstall)
    const common = commonArgs({
      version: y.version,
      nodePath: process.execPath, // Electron itself, see the environment below
      cookiesFromBrowser: this.settings().cookiesFromBrowser,
      ffmpegPath: await this.tools.ffmpegPath().catch(() => undefined),
    })
    return run(y.path, build(common), {
      ...opts,
      env: cleanEnv({ ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }),
    })
  }

  /** When YouTube has moved on, a newer yt-dlp is usually already out: fetch it and try once more. */
  private async withUpdate<T>(job: () => Promise<T>, onInstall?: () => void): Promise<T> {
    try {
      return await job()
    } catch (e) {
      if (!(e instanceof YtdlpError) || !['outdated', 'format'].includes(e.kind)) throw e
      onInstall?.()
      if (!(await this.tools.updateIfNewer())) throw e
      return job()
    }
  }

  private async info(url: string, timeoutMs: number): Promise<YtInfo> {
    const r = await this.exec((c) => probeArgs(c, url), { timeoutMs })
    if (r.timedOut) throw new UserError('The site took too long to answer. Try again.', r.stderr.slice(-1000))
    if (r.code !== 0) throw new YtdlpError(r.stderr)
    try {
      const info = JSON.parse(r.stdout) as YtInfo | null
      if (info) return info
    } catch {
      // handled below
    }
    throw new YtdlpError(r.stderr || 'ERROR: yt-dlp returned no data')
  }

  async probe(input: string): Promise<ProbeResult> {
    const url = checkUrl(input)
    const list = playlistUrl(url)
    const [result, playlist] = await Promise.all([
      this.withUpdate(async () => toProbeResult(await this.info(url, 120_000), url)),
      list ? this.info(list, 25_000).then(playlistOf, () => undefined) : undefined,
    ])
    if (!result.playlist && playlist && playlist.entries.length > 1) result.playlist = playlist
    if (result.thumbnail) result.thumbnail = await this.inlineImage(result.thumbnail)
    return result
  }

  /** Fills `dir` with media.*, media.info.json and perhaps cover.* */
  async download(req: DownloadRequest, dir: string, opts: { signal?: AbortSignal; onProgress: (p: Progress) => void; onInstall: () => void }): Promise<{ file: string; cover?: string; info: YtInfo }> {
    const url = checkUrl(req.url)
    return this.withUpdate(async () => {
      const meter = new ProgressMeter()
      const r = await this.exec(
        (c) => downloadArgs(c, { ...req, url }, url),
        {
          cwd: dir,
          signal: opts.signal,
          onStdoutLine: (line) => {
            if (line.includes(FORMATS) && meter.formats(line)) return opts.onProgress({})
            const p = parseProgress(line)
            if (p) opts.onProgress({ progress: meter.update(p), speed: formatSpeed(p.speed), eta: formatEta(p.eta) })
          },
        },
        opts.onInstall,
      )
      const names = await readdir(dir)
      const file = names.find((n) => /^media\.[a-z0-9]+$/i.test(n) && !/\.(json|part|ytdl)$/i.test(n))
      if (r.code !== 0) throw new YtdlpError(r.stderr)
      // success without a file: the !is_live filter turned it down
      if (!file) throw /^ERROR/m.test(r.stderr) ? new YtdlpError(r.stderr) : new UserError('This is live right now. It can be downloaded after the stream has ended.', r.stderr.slice(-1000))
      const info = JSON.parse(await readFile(join(dir, 'media.info.json'), 'utf8').catch(() => '{}')) as YtInfo
      const cover = names.find((n) => n.startsWith('cover.'))
      return { file: join(dir, file), cover: cover && join(dir, cover), info }
    }, opts.onInstall)
  }

  /** Never throws except when cancelled: what didn't work comes back as notes. */
  async subtitles(wanted: { lang: string; auto: boolean }[], dir: string, from: { infoJson: string } | { url: string }, signal?: AbortSignal): Promise<{ subs: FetchedSubtitle[]; notes: string[] }> {
    const subs: FetchedSubtitle[] = []
    const notes: string[] = []
    for (const auto of [false, true]) {
      const langs = [...new Set(wanted.filter((w) => w.auto === auto).map((w) => w.lang))]
      if (!langs.length) continue
      let stderr = ''
      try {
        stderr = (await this.exec((c) => subtitleArgs(c, langs, auto, from), { cwd: dir, signal })).stderr
      } catch (e) {
        if (isCancelled(e)) throw e
        stderr = e instanceof Error ? e.message : String(e)
      }
      const prefix = auto ? 'auto.' : 'manual.'
      const names = (await readdir(dir)).filter((n) => n.startsWith(prefix))
      for (const lang of langs) {
        const name = names.find((n) => n.slice(prefix.length, -extname(n).length) === lang)
        const cues = name ? await readFile(join(dir, name)).then((b) => readSubtitles(b, name), () => []) : []
        const spoken = /^en-ja/.test(lang) ? 'en' : lang
        if (cues.length) subs.push({ lang: spoken, auto, cues, label: `${langLabel(spoken)}${auto ? ' (automatic)' : ''}` })
        else {
          const why = stderr.split(/\r?\n/).filter((l) => /^(ERROR|WARNING)/.test(l) && l.includes(`'${lang}'`)).at(-1) ?? stderr.split(/\r?\n/).filter((l) => /^ERROR/.test(l)).at(-1)
          notes.push(`${langLabel(spoken)}${auto ? ' automatic' : ''} subtitles couldn't be downloaded${name ? ': the file was empty.' : /429/.test(why ?? '') ? ' because YouTube is limiting requests. Try again later.' : `. ${why ?? 'The video doesn\'t offer them.'}`}`)
        }
      }
    }
    return { subs, notes }
  }
}

export const spokenLanguage = (info: YtInfo): string | undefined => info.language ?? originalAutoLang(info)
