import { createHash } from 'node:crypto'
import { chmod, mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { sep } from 'node:path'
import { join } from 'node:path'
import bundledFfmpeg from 'ffmpeg-static'
import type { Settings, ToolStatus } from '@shared/types'
import { watchdog } from './download'
import { CancelledError, UserError } from './errors'
import { isExecutable, run, which } from './proc'
import { atLeast } from './youtube/args'

const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases'

/** Name of the self-contained yt-dlp build for this machine. */
export function ytdlpAsset(platform: string = process.platform, arch: string = process.arch): string | undefined {
  if (platform === 'linux') return arch === 'x64' ? 'yt-dlp_linux' : arch === 'arm64' ? 'yt-dlp_linux_aarch64' : undefined
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_arm64.exe' : arch === 'ia32' ? 'yt-dlp_x86.exe' : 'yt-dlp.exe'
  if (platform === 'darwin') return 'yt-dlp_macos'
  return undefined
}

export function checksumFor(sums: string, asset: string): string | undefined {
  for (const line of sums.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(line)
    if (m && m[2] === asset) return m[1].toLowerCase()
  }
  return undefined
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
type Found<S extends string> = { path: string; source: S }

export class Tools {
  private installing?: Promise<void>
  private versions = new Map<string, Promise<string | undefined>>()
  constructor(
    private readonly binDir: string,
    private readonly settings: () => Settings,
    private readonly fetch: Fetch,
    private readonly onProgress: (p: { tool: 'yt-dlp'; progress?: number }) => void,
  ) {}

  private get managedPath(): string {
    return join(this.binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
  }

  private async findYtdlp(): Promise<Found<'managed' | 'system' | 'custom'> | undefined> {
    const custom = this.settings().ytdlpPath
    if (custom) return { path: custom, source: 'custom' }
    if (await isExecutable(this.managedPath)) return { path: this.managedPath, source: 'managed' }
    const system = await which('yt-dlp')
    return system ? { path: system, source: 'system' } : undefined
  }

  private async findFfmpeg(): Promise<Found<'bundled' | 'system' | 'custom'> | undefined> {
    const custom = this.settings().ffmpegPath
    if (custom) return { path: custom, source: 'custom' }
    // programs can't be started from inside the archive; electron-builder unpacks this one next to it
    const bundled = bundledFfmpeg?.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
    if (bundled && (await isExecutable(bundled))) return { path: bundled, source: 'bundled' }
    const system = await which('ffmpeg')
    return system ? { path: system, source: 'system' } : undefined
  }

  private async version(path: string, args: string[], pattern: RegExp): Promise<string | undefined> {
    const s = await stat(path).catch(() => null)
    const key = `${path}|${s?.mtimeMs}|${s?.size}`
    let v = this.versions.get(key)
    if (!v) {
      v = run(path, args, { timeoutMs: 40_000 }).then(
        (r) => (r.code === 0 ? pattern.exec(r.stdout)?.[1] : undefined),
        () => undefined,
      )
      this.versions.set(key, v)
      void v.then((ok) => ok ?? this.versions.delete(key)) // look again next time
    }
    return v
  }

  private ytdlpVersion = (path: string): Promise<string | undefined> => this.version(path, ['--ignore-config', '--version'], /^(\d{4}\.\d{1,2}\.\d{1,2}\S*)/m)
  private ffmpegVersion = (path: string): Promise<string | undefined> => this.version(path, ['-version'], /^ffmpeg version (\S+)/m)

  async status(): Promise<ToolStatus> {
    const [y, f] = await Promise.all([this.findYtdlp(), this.findFfmpeg()])
    const [yv, fv] = await Promise.all([y && this.ytdlpVersion(y.path), f && this.ffmpegVersion(f.path)])
    return { ytdlp: { ok: !!yv, version: yv, ...y }, ffmpeg: { ok: !!fv, version: fv, ...f } }
  }

  ffmpegPath = async (): Promise<string> => {
    const f = await this.findFfmpeg()
    if (f?.source === 'custom' && !(await isExecutable(f.path))) throw new UserError('The ffmpeg chosen in Settings can\'t be started. Pick another file or clear the setting.', f.path)
    if (!f) throw new UserError('ffmpeg is missing. Install it with your package manager, or choose the program in Settings.')
    return f.path
  }

  /** Installs the managed yt-dlp when there is none at all. */
  async ytdlp(signal?: AbortSignal, onInstall?: () => void): Promise<{ path: string; version?: string; source: string }> {
    let y = await this.findYtdlp()
    if (!y) {
      onInstall?.()
      await this.installYtdlp(signal)
      y = await this.findYtdlp()
    }
    const version = y && (await this.ytdlpVersion(y.path))
    if (!y || !version) {
      const hint = y?.source === 'custom' ? 'Pick another file or clear the setting.' : y?.source === 'managed' ? 'Install it again in Settings.' : 'Reinstall it, or let Yokuyo download its own copy in Settings.'
      throw new UserError(`yt-dlp can't be started. ${hint}`, y?.path)
    }
    return { ...y, version }
  }

  /** Downloads the newest release unless that is what's there. Calls at the same time share one download. */
  installYtdlp(signal?: AbortSignal): Promise<void> {
    this.installing ??= this.install().finally(() => (this.installing = undefined))
    if (!signal) return this.installing
    return new Promise((resolve, reject) => {
      const stop = (): void => reject(new CancelledError())
      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      this.installing!.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
    })
  }

  /** True when a newer release was put in place. */
  async updateIfNewer(): Promise<boolean> {
    if ((await this.findYtdlp())?.source !== 'managed') return false
    const before = await this.ytdlpVersion(this.managedPath)
    try {
      await this.installYtdlp()
    } catch {
      return false
    }
    return (await this.ytdlpVersion(this.managedPath)) !== before
  }

  private async get(url: string, init?: RequestInit): Promise<Response> {
    let res: Response
    try {
      res = await this.fetch(url, init)
    } catch (e) {
      throw new UserError("Yokuyo couldn't reach GitHub to download yt-dlp. Check your internet connection and try again.", String(e))
    }
    if (!res.ok) throw new UserError(`GitHub didn't hand out yt-dlp (error ${res.status}). Try again later, or install yt-dlp with your package manager.`, url)
    return res
  }

  private async install(): Promise<void> {
    const asset = ytdlpAsset()
    if (!asset) throw new UserError('There is no ready-made yt-dlp for this computer. Install it with your package manager and choose it in Settings.')
    this.onProgress({ tool: 'yt-dlp' })
    const watch = watchdog()
    const { signal } = watch
    try {
      // "latest" redirects to the tag, which saves a call to GitHub's rate-limited API
      const latest = await this.get(`${RELEASES}/latest`, { method: 'HEAD', signal })
      const tag = /\/releases\/tag\/([\w.-]+)$/.exec(latest.url)?.[1]
      const from = tag ? `${RELEASES}/download/${tag}` : `${RELEASES}/latest/download`
      if (tag && (await isExecutable(this.managedPath))) {
        const have = await this.ytdlpVersion(this.managedPath)
        if (have && atLeast(have, tag)) return
      }
      watch.feed()
      const expected = checksumFor(await (await this.get(`${from}/SHA2-256SUMS`, { signal })).text(), asset)
      if (!expected) throw new UserError("yt-dlp's checksum list is incomplete, so the download can't be verified. Try again later.")

      const res = await this.get(`${from}/${asset}`, { signal })
      const total = Number(res.headers.get('content-length')) || 0
      await mkdir(this.binDir, { recursive: true })
      const tmp = `${this.managedPath}.part`
      const hash = createHash('sha256')
      const file = await open(tmp, 'w')
      try {
        let done = 0
        let told = 0
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          watch.feed()
          await file.writeFile(chunk)
          hash.update(chunk)
          done += chunk.length
          if (total && Date.now() - told > 100) {
            told = Date.now()
            this.onProgress({ tool: 'yt-dlp', progress: Math.min(0.99, done / total) })
          }
        }
        await file.close()
        if (hash.digest('hex') !== expected) {
          throw new UserError("The downloaded yt-dlp doesn't match its published checksum, so it was thrown away. Try again.")
        }
        await chmod(tmp, 0o755)
        await rename(tmp, this.managedPath)
      } catch (e) {
        await file.close().catch(() => undefined)
        await rm(tmp, { force: true })
        if (e instanceof UserError || (e as NodeJS.ErrnoException).code) throw e
        throw new UserError('The download of yt-dlp was interrupted. Check your internet connection and try again.', String(e))
      }
    } finally {
      watch.stop()
      this.onProgress({ tool: 'yt-dlp', progress: 1 })
    }
  }
}
