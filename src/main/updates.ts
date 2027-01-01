import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { access, chmod, readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { move } from './move'
import { REPO, newerThan } from '@shared/repo'
import type { Release, UpdateStatus } from '@shared/types'
import { fetchFile, type Fetch } from './download'
import { CancelledError, UserError, isCancelled } from './errors'
import { readJson, writeJson } from './store'

const DAY = 86_400_000
const HOUR = 3_600_000

/** A release with the file for this computer, if it has one. Without a checksum there is nothing to check a download by, so it doesn't count. */
export interface FoundRelease extends Release { file?: { name: string; url: string; size: number; sha256: string } }
interface Saved { checkedAt?: number; releases?: FoundRelease[]; skipped?: string }

/** How the file for this computer ends. Every release has one of each; releases must keep these names. */
export const assetEnd = (platform: string = process.platform, arch: string = process.arch): string =>
  platform === 'win32' ? '-windows-x64.exe' : platform === 'darwin' ? `-mac-${arch === 'arm64' ? 'arm64' : 'x64'}.dmg` : '-linux-x86_64.AppImage'

/** What GitHub says about the releases, newest first. Anything unexpected is left out. */
export function readReleases(raw: unknown, suffix = assetEnd()): FoundRelease[] {
  if (!Array.isArray(raw)) return []
  const out: FoundRelease[] = []
  for (const r of raw as Record<string, unknown>[]) {
    const version = /^v?(\d+\.\d+\.\d+)$/.exec(String(r?.tag_name))?.[1]
    if (!version || r.draft || r.prerelease) continue
    const asset = (Array.isArray(r.assets) ? (r.assets as Record<string, unknown>[]) : []).find((a) => /^[\w.-]+$/.test(String(a?.name)) && String(a.name).endsWith(suffix))
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(String(asset?.digest))?.[1].toLowerCase()
    const url = String(asset?.browser_download_url)
    out.push({
      version, notes: typeof r.body === 'string' ? r.body : '', at: Date.parse(String(r.published_at)) || 0,
      ...(asset && sha256 && url.startsWith(`${REPO}/releases/download/`) ? { file: { name: String(asset.name), url, size: Number(asset.size) || 0, sha256 } } : {}),
    })
  }
  return out.sort((a, b) => newerThan(b.version, a.version))
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Where the new version goes. A file without a version in its name is replaced, so whatever starts it starts the new one.
 *  Otherwise the new one goes beside it under its own name, and the old one stays. */
export const targetFor = (running: string, asset: string): string => (/\d+\.\d+/.test(basename(running)) ? join(dirname(running), asset) : running)

/** Asks GitHub for new versions, and fetches one when it is told to. */
export class Updates {
  private saved: Saved = {}
  private checking?: Promise<void>
  private loading?: AbortController
  private progress?: number
  private ready?: { version: string; path: string }
  private timer?: NodeJS.Timeout

  constructor(private readonly o: {
    file: string; current: string; /** the AppImage that is running, if it is one */ appImage?: string
    /** on Windows: the folder for the installer of the new version, if this copy was installed */ installers?: string; suffix?: string
    enabled: () => boolean; fetch: Fetch; changed: (s: UpdateStatus) => void; restart: (path: string) => void; now?: () => number
  }) {}

  private now = (): number => (this.o.now ?? Date.now)()
  private get news(): FoundRelease[] { return (this.saved.releases ?? []).filter((r) => newerThan(r.version, this.o.current) > 0) }

  async load(): Promise<void> {
    this.saved = (await readJson<Saved>(this.o.file)) ?? {}
  }

  /** Looks soon after the start, and then once a day for as long as the app is open. A failure waits for the next time, without a word. */
  watch(first = 8000): void {
    const look = (): void => { if (this.due()) void this.look().catch(() => undefined) }
    setTimeout(look, first).unref()
    this.timer = setInterval(look, HOUR)
    this.timer.unref()
  }
  due = (): boolean => this.o.enabled() && !(Math.abs(this.now() - (this.saved.checkedAt ?? 0)) < DAY)

  status(): UpdateStatus {
    const news = this.news
    const newest = news[0]
    return {
      current: this.o.current, checkedAt: this.saved.checkedAt,
      news: news.map(({ version, notes, at }) => ({ version, notes, at })),
      skipped: !!newest && this.saved.skipped === newest.version,
      canInstall: !!newest?.file && !!(this.o.appImage || this.o.installers),
      size: newest?.file?.size,
      stage: this.loading ? 'downloading' : this.ready && this.ready.version === newest?.version ? 'ready' : undefined,
      progress: this.loading && this.progress,
      ...(this.o.installers ? { installer: true } : {}),
      ...(this.ready && !this.o.installers && this.ready.path !== this.o.appImage ? { savedAs: this.ready.path } : {}),
    }
  }
  private tell(): UpdateStatus { const s = this.status(); this.o.changed(s); return s }

  async check(): Promise<UpdateStatus> {
    await this.look()
    return this.status()
  }
  private look(): Promise<void> {
    this.checking ??= this.ask().finally(() => (this.checking = undefined))
    return this.checking
  }
  private async ask(): Promise<void> {
    let res: Response
    try {
      res = await this.o.fetch(`${REPO.replace('https://github.com/', 'https://api.github.com/repos/')}/releases?per_page=30`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
    } catch (e) {
      throw new UserError("Yokuyo couldn't reach GitHub to look for a new version. Check your internet connection and try again.", String(e))
    }
    if (!res.ok) throw new UserError(`GitHub didn't say whether there is a new version (error ${res.status}). Try again later.`)
    // The sign-in page of a hotel's Wi-Fi also answers, and says nothing about versions.
    const answer: unknown = await res.json().catch(() => null)
    if (!Array.isArray(answer)) throw new UserError("Yokuyo couldn't reach GitHub to look for a new version. Check your internet connection and try again.", 'The answer was not a list of releases.')
    const releases = readReleases(answer, this.o.suffix).filter((r) => newerThan(r.version, this.o.current) > 0)
    this.saved = { ...this.saved, checkedAt: this.now(), releases }
    await writeJson(this.o.file, this.saved)
    this.tell()
  }

  async skip(version: string): Promise<UpdateStatus> {
    this.saved = { ...this.saved, skipped: String(version) }
    await writeJson(this.o.file, this.saved)
    return this.tell()
  }

  /** Downloads the newest version next to the running one and checks it. Nothing that runs changes until a restart. */
  async install(): Promise<UpdateStatus> {
    const release = this.news[0]
    const running = this.o.appImage
    const { installers } = this.o
    if (!release?.file || !(running || installers)) throw new UserError('This copy of Yokuyo can’t update itself. Download the new version from GitHub.')
    if (this.loading || this.status().stage === 'ready') return this.status()
    const { file } = release
    const loading = (this.loading = new AbortController())
    this.progress = undefined
    const { skipped, ...saved } = this.saved
    this.saved = saved // getting it after all brings its button back
    this.tell()
    try {
      if (skipped) await writeJson(this.o.file, saved)
      if (running) await access(dirname(running), constants.W_OK).catch(() => {
        throw new UserError("Yokuyo isn't allowed to write to the folder it is in. Download the new version from GitHub, or move Yokuyo to a folder of your own.")
      })
      const target = running ? targetFor(running, file.name) : join(installers!, file.name)
      const inPlace = !!running && target === running
      let dest = inPlace ? `${running}.new` : target
      // Another file may have this name already. The right one saves the download, and a different one isn't ours to replace.
      for (let i = 2; await stat(dest).catch(() => null); i++) {
        if ((await sha256Of(dest)) === file.sha256) break
        if (inPlace || !running) { await rm(dest); break }
        dest = join(dirname(target), `${basename(target, extname(target))}-${i}${extname(target)}`)
      }
      await fetchFile({
        url: file.url, dest, hash: { algorithm: 'sha256', hex: file.sha256 }, what: 'the new version', signal: loading.signal, fetch: this.o.fetch,
        onBytes: (done, total) => { this.progress = Math.min(0.99, done / (total || file.size || Infinity)); this.tell() },
      })
      await chmod(dest, 0o755)
      // installers of earlier updates have done their work
      if (!running) for (const f of await readdir(installers!)) if (f !== file.name) await rm(join(installers!, f), { force: true }).catch(() => undefined)
      // The running program keeps the old file open, so it goes on undisturbed.
      if (inPlace) await move(dest, running!)
      this.ready = { version: release.version, path: inPlace ? running! : dest }
    } catch (e) {
      if (!isCancelled(e) && !(e instanceof CancelledError)) throw e
    } finally {
      this.loading = undefined
      this.tell()
    }
    return this.status()
  }
  async cancel(): Promise<void> { this.loading?.abort() }

  async restart(): Promise<void> {
    if (!this.ready || !(await stat(this.ready.path).catch(() => null))) throw new UserError('The new version is no longer where Yokuyo saved it. Download it again.')
    this.o.restart(this.ready.path)
  }
  close(): void { clearInterval(this.timer); this.loading?.abort() }
}
