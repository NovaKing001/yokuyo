import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { REPO, issueUrl, newerThan } from '@shared/repo'
import { Updates, assetEnd, readReleases, targetFor } from '../../src/main/updates'

const NEW = Buffer.from('the new app')
const name = (v: string) => `Yokuyo-${v}-linux-x86_64.AppImage`
const release = (v: string, more: object = {}, asset: object = {}) => ({
  tag_name: `v${v}`, draft: false, prerelease: false, body: `Notes of ${v}`, published_at: '2027-01-02T02:00:00Z',
  assets: [{ name: name(v), size: NEW.length, digest: `sha256:${createHash('sha256').update(NEW).digest('hex')}`, browser_download_url: `${REPO}/releases/download/v${v}/${name(v)}`, ...asset }], ...more,
})

describe('versions', () => {
  it('are compared by number, not by letter', () => {
    expect(newerThan('1.10.0', '1.9.3')).toBeGreaterThan(0)
    expect(newerThan('1.17.0', '1.17.0')).toBe(0)
    expect(newerThan('1.16.9', '1.17.0')).toBeLessThan(0)
  })
  it('come newest first, without drafts, previews and other tags', () => {
    expect(readReleases([release('1.9.0'), release('1.10.0'), release('2.0.0', { draft: true }), release('2.1.0', { prerelease: true }), { tag_name: 'test' }, null]).map((r) => r.version)).toEqual(['1.10.0', '1.9.0'])
    expect(readReleases({ message: 'rate limit' })).toEqual([])
  })
  it('have a file for each system', () => {
    expect([assetEnd('linux', 'x64'), assetEnd('win32', 'x64'), assetEnd('darwin', 'arm64'), assetEnd('darwin', 'x64')]).toEqual(['-linux-x86_64.AppImage', '-windows-x64.exe', '-mac-arm64.dmg', '-mac-x64.dmg'])
  })
  it('have no file without a checksum, or from another place', () => {
    expect(readReleases([release('1.0.0')], assetEnd('linux'))[0].file?.name).toBe(name('1.0.0'))
    expect(readReleases([release('1.0.0', {}, { digest: null })])[0].file).toBeUndefined()
    expect(readReleases([release('1.0.0', {}, { browser_download_url: 'https://example.com/x.AppImage' })])[0].file).toBeUndefined()
    expect(readReleases([release('1.0.0', {}, { name: `../${name('1.0.0')}` })])[0].file).toBeUndefined()
  })
  it('replace only a file that has no version in its name', () => {
    expect(targetFor('/a/Yokuyo.AppImage', name('2.0.0'))).toBe('/a/Yokuyo.AppImage')
    expect(targetFor(join('a', name('1.0.0')), name('2.0.0'))).toBe(join('a', name('2.0.0')))
  })
})

describe('a report', () => {
  it('has only the version and the system filled in', () => {
    const url = new URL(issueUrl('bug', { version: '1.17.0', system: 'Arch Linux', kernel: 'Linux 6.18 x64', desktop: 'KDE, wayland' }))
    expect(Object.fromEntries(url.searchParams)).toEqual({ template: 'bug.yml', version: '1.17.0', system: 'Arch Linux, Linux 6.18 x64, KDE, wayland' })
  })
  it('fits the forms on GitHub', async () => {
    for (const kind of ['bug', 'idea'] as const) {
      const form = await readFile(join(import.meta.dirname, `../../.github/ISSUE_TEMPLATE/${kind}.yml`), 'utf8')
      for (const key of new URL(issueUrl(kind, { version: '1', system: 's', kernel: 'k' })).searchParams.keys()) if (key !== 'template') expect(form).toContain(`id: ${key}`)
    }
  })
})

describe('updating', () => {
  let dir: string
  let asked: string[]
  let now: number
  let on: boolean
  let list: unknown[]
  let started: string[]
  let body: Buffer
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-up-')); asked = []; now = 1e12; on = true; list = [release('1.18.0'), release('1.17.1'), release('1.17.0')]; started = []; body = NEW })
  afterEach(() => rm(dir, { recursive: true, force: true }))
  const make = async (appImage?: string, current = '1.17.0') => {
    if (appImage && !(await stat(join(dir, appImage)).catch(() => null))) await writeFile(join(dir, appImage), 'the old app')
    const u = new Updates({
      file: join(dir, 'updates.json'), current, appImage: appImage && join(dir, appImage), enabled: () => on, now: () => now, changed: () => undefined, restart: (p) => started.push(p), suffix: assetEnd('linux'),
      fetch: async (url) => { asked.push(url); return url.startsWith('https://api.') ? new Response(JSON.stringify(list)) : new Response(new Uint8Array(body)) },
    })
    await u.load()
    return u
  }

  it('asks once a day, and only when it may', async () => {
    const u = await make()
    expect(u.due()).toBe(true)
    await u.check()
    expect(asked).toEqual(['https://api.github.com/repos/NovaKing001/yokuyo/releases?per_page=30'])
    expect(u.due()).toBe(false)
    now += 86_400_001
    expect(u.due()).toBe(true)
    on = false
    expect(u.due()).toBe(false)
  })
  it('knows what is new after a start without the internet, and forgets what is installed', async () => {
    await (await make()).check()
    expect((await make()).status().news.map((r) => r.version)).toEqual(['1.18.0', '1.17.1'])
    expect((await make(undefined, '1.18.0')).status().news).toEqual([])
  })
  it('stays quiet about a skipped version until there is a newer one', async () => {
    const u = await make()
    await u.check()
    expect((await u.skip('1.18.0')).skipped).toBe(true)
    list = [release('1.19.0'), ...list]
    expect((await u.check()).skipped).toBe(false)
  })
  it('shows a skipped version again once it is wanted after all', async () => {
    const u = await make('Yokuyo.AppImage')
    await u.check()
    await u.skip('1.18.0')
    expect(await u.install()).toMatchObject({ skipped: false, stage: 'ready' })
    expect((await make('Yokuyo.AppImage')).status().skipped).toBe(false)
  })
  it('does not take the sign-in page of a Wi-Fi for an answer', async () => {
    const u = await make()
    await u.check()
    now += 1000
    const strange = new Updates({ file: join(dir, 'updates.json'), current: '1.17.0', enabled: () => true, now: () => now, changed: () => undefined, restart: () => undefined, fetch: async () => new Response('<html>Sign in</html>') })
    await strange.load()
    await expect(strange.check()).rejects.toThrow(/couldn't reach GitHub/)
    expect(strange.status()).toMatchObject({ checkedAt: 1e12, news: [{ version: '1.18.0' }, { version: '1.17.1' }] })
  })
  it('takes the place of a file without a version in its name', async () => {
    const u = await make('Yokuyo.AppImage')
    await u.check()
    expect(await u.install()).toMatchObject({ stage: 'ready', canInstall: true })
    expect(u.status().savedAs).toBeUndefined()
    expect(await readFile(join(dir, 'Yokuyo.AppImage'))).toEqual(NEW)
    if (process.platform !== 'win32') expect((await stat(join(dir, 'Yokuyo.AppImage'))).mode & 0o111).toBeTruthy()
    expect((await readdir(dir)).sort()).toEqual(['Yokuyo.AppImage', 'updates.json'])
    await u.restart()
    expect(started).toEqual([join(dir, 'Yokuyo.AppImage')])
  })
  it('goes beside a file with a version in its name, and leaves others alone', async () => {
    await writeFile(join(dir, name('1.18.0')), 'another build')
    const u = await make(name('1.17.0'))
    await u.check()
    const path = join(dir, 'Yokuyo-1.18.0-linux-x86_64-2.AppImage')
    expect((await u.install()).savedAs).toBe(path)
    expect(await readFile(join(dir, name('1.18.0')), 'utf8')).toBe('another build')
    expect(await readFile(join(dir, name('1.17.0')), 'utf8')).toBe('the old app')
    // the same again finds the file that is there
    const again = await make(name('1.17.0'))
    asked = []
    expect((await again.install()).savedAs).toBe(path)
    expect(asked).toEqual([])
  })
  it('throws a changed download away and keeps the old app', async () => {
    body = Buffer.from('something else')
    const u = await make('Yokuyo.AppImage')
    await u.check()
    await expect(u.install()).rejects.toThrow(/checksum/)
    expect(u.status().stage).toBeUndefined()
    expect(await readFile(join(dir, 'Yokuyo.AppImage'), 'utf8')).toBe('the old app')
  })
  it('fetches an installer on Windows, and clears away the last one', async () => {
    const exe = 'Yokuyo-1.18.0-windows-x64.exe'
    list = [release('1.18.0', {}, { name: exe, browser_download_url: `${REPO}/releases/download/v1.18.0/${exe}` })]
    const installers = join(dir, 'update')
    await mkdir(installers)
    await writeFile(join(installers, 'Yokuyo-1.17.5-windows-x64.exe'), 'old')
    await writeFile(join(installers, exe), 'only half of it')
    const u = new Updates({
      file: join(dir, 'updates.json'), current: '1.17.0', installers, enabled: () => true, changed: () => undefined, restart: (p) => started.push(p), suffix: assetEnd('win32'),
      fetch: async (url) => (url.startsWith('https://api.') ? new Response(JSON.stringify(list)) : new Response(new Uint8Array(body))),
    })
    expect((await u.check()).canInstall).toBe(true)
    const s = await u.install()
    expect(s).toMatchObject({ stage: 'ready', installer: true })
    expect(s.savedAs).toBeUndefined()
    expect(await readdir(installers)).toEqual([exe])
    expect(await readFile(join(installers, exe))).toEqual(NEW)
    await u.restart()
    expect(started).toEqual([join(installers, exe)])
  })
  it('only points to GitHub when it is no AppImage', async () => {
    const u = await make()
    await u.check()
    expect(u.status().canInstall).toBe(false)
    await expect(u.install()).rejects.toThrow(/GitHub/)
  })
  it('says so when GitHub does not answer', async () => {
    const u = new Updates({ file: join(dir, 'x.json'), current: '1.0.0', enabled: () => true, changed: () => undefined, restart: () => undefined, fetch: async () => { throw new Error('offline') } })
    await expect(u.check()).rejects.toThrow(/couldn't reach GitHub/)
    expect(u.due()).toBe(true)
  })
})
