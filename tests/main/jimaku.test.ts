import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Jimaku, queries, type KnownVideo } from '../../src/main/jimaku'
import { alike, fileRank, fit, parseName, parsePath } from '../../src/main/jimaku/name'
import { Library } from '../../src/main/library'
import type { MediaSource } from '../../src/shared/types'
import { makeZip } from './zip'

describe('the name of a video', () => {
  it.each([
    ['[SubsPlease] Sousou no Frieren - 05 (1080p) [ABCD1234].mkv', { title: 'Sousou no Frieren', episode: 5 }],
    ['Frieren.Beyond.Journeys.End.S01E05.1080p.WEB-DL.AAC2.0.H.264-VARYG.mkv', { title: 'Frieren Beyond Journeys End', season: 1, episode: 5 }],
    ['葬送のフリーレン 第5話「死者の幻影」.mp4', { title: '葬送のフリーレン', episode: 5 }],
    ['【公式】逃げるは恥だが役に立つ 第十一話', { title: '逃げるは恥だが役に立つ', episode: 11 }],
    ['[Erai-raws] Oshi no Ko 2nd Season - 03v2 [1080p].mkv', { title: 'Oshi no Ko', season: 2, episode: 3 }],
    ['[SubsPlease] Shirokuma Cafe - 02.ja.srt', { title: 'Shirokuma Cafe', episode: 2 }],
    ['しろくまカフェ.S01E02.WEBRip.Netflix.ja[cc].srt', { title: 'しろくまカフェ', season: 1, episode: 2 }],
    ['Hanzawa Naoki 1x05.mkv', { title: 'Hanzawa Naoki', season: 1, episode: 5 }],
    ['Bocchi the Rock! EP08.mkv', { title: 'Bocchi the Rock!', episode: 8 }],
    ['Your Name (2016) [1080p] [BluRay].mp4', { title: 'Your Name' }],
    ['Blade Runner 2049', { title: 'Blade Runner 2049' }],
    ['進撃の巨人 第2期 #３', { title: '進撃の巨人', season: 2, episode: 3 }],
    ['Show_Name_-_12_[720p].mkv', { title: 'Show Name', episode: 12 }],
  ])('%s', (name, want) => { expect(parseName(name)).toEqual(want) })
  it('is taken from the folders when the file has none', () => {
    expect(parsePath('/v/しろくまカフェ/Season 2/05.mkv')).toEqual({ title: 'しろくまカフェ', season: 2, episode: 5 })
    expect(parsePath('/v/[Moozzi2] Hyouka [BD 1080p]/07.mkv')).toEqual({ title: 'Hyouka', episode: 7 })
    expect(parsePath('/v/Anime/Hyouka - 07.mkv')).toEqual({ title: 'Hyouka', episode: 7 })
    expect(parsePath('/v/Dr. Stone/Season 3/Dr. Stone - S03E02.mkv')).toEqual({ title: 'Dr. Stone', season: 3, episode: 2 })
  })
  it('finds the right season among its sisters', () => {
    const one = ['Oshi no Ko', '【推しの子】']
    const two = ['Oshi no Ko 2nd Season', '【推しの子】 第2期']
    expect(fit({ titles: ['Oshi no Ko'], season: 2 }, two)).toBeGreaterThan(fit({ titles: ['Oshi no Ko'], season: 2 }, one) + 0.1)
    expect(fit({ titles: ['Oshi no Ko'] }, one)).toBeGreaterThan(fit({ titles: ['Oshi no Ko'] }, two) + 0.1)
    expect(fit({ titles: ['推しの子'], season: 2 }, two)).toBeGreaterThan(1)
    expect(alike('Frieren', "Frieren: Beyond Journey's End")).toBeGreaterThan(0.7)
    expect(alike('Hyouka', 'Haikyuu!!')).toBeLessThan(0.4)
  })
  it('puts Japanese files and those of the same release first', () => {
    const video = 'Show.S01E05.1080p.NF.WEB-DL-VARYG.mkv'
    const names = ['[Group] Show - 05 [BD].ass', 'Show.S01E05.en.srt', 'Show.S01E05.WEBRip.Netflix.ja[cc].srt']
    expect(names.sort((a, b) => fileRank(b, video) - fileRank(a, video))).toEqual(['Show.S01E05.WEBRip.Netflix.ja[cc].srt', '[Group] Show - 05 [BD].ass', 'Show.S01E05.en.srt'])
  })
  it('searches for short forms too, and never for nothing', () => {
    expect(queries(["Frieren: Beyond Journey's End"])).toEqual(['Frieren Beyond Journey s End', 'Frieren'])
    expect(queries(['', '!'])).toEqual([])
  })
})

const SRT = '1\n00:00:01,000 --> 00:00:03,000\nこんにちは\n\n2\n00:00:04,000 --> 00:00:06,000\nいい天気ですね\n'
const KEY = 'AAAAsecretKEY_123'
const entries = [
  { id: 1, name: 'Shirokuma Cafe', japanese_name: 'しろくまカフェ', english_name: 'Polar Bear Cafe', flags: { anime: true }, anilist_id: 12815, last_modified: '2025-01-01T00:00:00Z' },
  { id: 2, name: 'Hanzawa Naoki', japanese_name: '半沢直樹', flags: { anime: false }, tmdb_id: 'tv:61663', last_modified: '2025-01-01T00:00:00Z' },
  { id: 3, name: 'Nigeru wa Haji da ga Yaku ni Tatsu', japanese_name: '逃げるは恥だが役に立つ', flags: { anime: false }, last_modified: '2025-01-01T00:00:00Z' },
]
const listed: Record<number, string[]> = { 1: ['しろくまカフェ.S01E01.srt', 'しろくまカフェ.S01E02.srt', 'Shirokuma 01-50.zip', 'pack.rar'], 2: ['半沢直樹 第1話.srt', '半沢直樹 第2話.srt'], 3: ['all.zip'] }

describe('Jimaku', () => {
  let dir: string
  let lib: Library
  let calls: { url: string; auth: string | null; agent: string | null }[]
  let reply: ((url: URL) => Response | undefined) | undefined
  let known: KnownVideo | undefined
  const make = () => new Jimaku({
    file: join(dir, 'jimaku.json'), version: '1', library: lib, enabled: () => true, settled: async () => {}, known: async () => known,
    vault: { available: () => false, lock: (s) => s, open: (s) => s },
    fetch: async (u, init) => {
      const url = new URL(u)
      const h = new Headers(init?.headers)
      calls.push({ url: u, auth: h.get('authorization'), agent: h.get('user-agent') })
      expect(init?.redirect).toBe('error')
      const own = reply?.(url)
      if (own) return own
      const file = /^\/entry\/(\d+)\/download\/(.+)$/.exec(url.pathname)
      if (file) return new Response(decodeURIComponent(file[2]).endsWith('.zip') ? new Uint8Array(makeZip({ 'a/半沢 第1話.srt': SRT, 'a/半沢 第2話.srt': SRT, 'readme.txt': 'x' })) : SRT)
      if (h.get('authorization') !== KEY) return Response.json({ error: 'no', code: 1 }, { status: 401 })
      const q = url.searchParams
      if (url.pathname === '/api/entries/search') {
        const letters = [...(q.get('query') ?? '').toLowerCase().replace(/\s/g, '')]
        const inOrder = (name = '') => { let at = 0; for (const c of name.toLowerCase()) if (c === letters[at]) at++; return at === letters.length }
        return Response.json(entries.filter((e) => String(e.flags.anime) === q.get('anime') && (q.has('anilist_id') ? String(e.anilist_id) === q.get('anilist_id') : q.has('tmdb_id') ? e.tmdb_id === q.get('tmdb_id') : inOrder(e.name) || inOrder(e.japanese_name))))
      }
      const id = Number(/^\/api\/entries\/(\d+)\/files$/.exec(url.pathname)?.[1])
      const files = listed[id].map((name) => ({ name, url: `https://jimaku.cc/entry/${id}/download/${encodeURIComponent(name)}`, size: 100, last_modified: '2025-01-01T00:00:00Z' }))
      return Response.json(q.has('episode') ? files.filter((f) => f.name.includes(`第${q.get('episode')}話`)) : files)
    },
  })
  const add = async (title: string, source: MediaSource = { type: 'local', path: `/v/${title}.mkv` }) => lib.add(await lib.workDir(), { title, kind: 'video', durationSec: 60, source, subtitles: [] })
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'jimaku-'))
    calls = []
    reply = known = undefined
    lib = new Library(join(dir, 'library.json'), join(dir, 'library'), () => undefined, () => ({ takeCount: 0 }), () => {})
    await lib.load()
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('tries the key first, keeps it to itself, and lets go of it', async () => {
    const j = make()
    await expect(j.setKey('two words')).rejects.toThrow("doesn't look like")
    expect(calls).toEqual([])
    await expect(j.setKey('wrong-key-1')).rejects.toThrow("doesn't accept")
    expect(j.status()).toEqual({ ready: false })
    expect(await j.setKey(` ${KEY}\n`)).toEqual({ ready: true, locked: false })
    // Windows has no such marks; there, the folder itself is closed to other users
    if (process.platform !== 'win32') expect((await stat(join(dir, 'jimaku.json'))).mode & 0o777).toBe(0o600)
    const again = make()
    await again.load()
    expect(again.status().ready).toBe(true)
    await again.forgetKey()
    expect(await readFile(join(dir, 'jimaku.json'), 'utf8')).not.toContain(KEY)
  })
  it('finds an anime by its file name and adds the episode', async () => {
    const j = make()
    await j.setKey(KEY)
    const item = await add('[Group] Shirokuma Cafe - 02 [1080p]')
    const found = await j.find(item.id)
    expect(found).toMatchObject({ sure: 1, guess: { query: 'Shirokuma Cafe', episode: 2 }, entries: [{ name: 'しろくまカフェ', romaji: 'Shirokuma Cafe', anime: true }] })
    const { files, fitting } = await j.files(item.id, 1, 2)
    expect([fitting, files[0].name]).toEqual([1, 'しろくまカフェ.S01E02.srt'])
    expect(files.find((f) => f.name === 'pack.rar')?.kind).toBe('other')
    const done = await j.add(item.id, { entry: 1, name: files[0].name, episode: 2 })
    if (!('item' in done)) throw new Error('not added')
    expect(done.item.activeSubtitleId).toBe(done.trackId)
    expect(done.item.subtitles[0]).toMatchObject({ origin: 'jimaku', lang: 'ja', label: 'Japanese (Jimaku)' })
    expect((await lib.cues(item.id, done.trackId)).map((c) => c.text)).toEqual(['こんにちは', 'いい天気ですね'])
    // the key goes to the API alone, every call says who asks
    expect(calls.filter((c) => c.url.includes('/download/')).map((c) => c.auth)).toEqual([null])
    expect(calls.every((c) => c.agent === 'Yokuyo/1')).toBe(true)
  })
  it('finds a drama by the number Jellyfin has, in two calls', async () => {
    const j = make()
    await j.setKey(KEY)
    calls = []
    known = { titles: ['Naoki Hanzawa'], season: 1, episode: 2, tmdb: 'tv:61663' }
    const item = await add('x', { type: 'jellyfin', serverId: 's', itemId: 'i', sourceId: 'x', streaming: 'direct' })
    expect(await j.find(item.id)).toMatchObject({ sure: 2 })
    expect(calls).toHaveLength(2)
    expect((await j.files(item.id, 2, 2)).files[0].name).toBe('半沢直樹 第2話.srt')
  })
  it('opens an archive: the right episode at once, or a choice', async () => {
    const j = make()
    await j.setKey(KEY)
    const item = await add('逃げるは恥だが役に立つ 第2話')
    expect(await j.find(item.id)).toMatchObject({ sure: 3 })
    const choice = await j.add(item.id, { entry: 3, name: 'all.zip' })
    expect('inside' in choice && choice.inside.files.map((f) => f.name)).toEqual(['a/半沢 第1話.srt', 'a/半沢 第2話.srt'])
    expect(await j.add(item.id, { entry: 3, name: 'all.zip', inside: 'a/半沢 第1話.srt' })).toMatchObject({ name: '半沢 第1話.srt' })
    expect(await j.add(item.id, { entry: 3, name: 'all.zip', episode: 2 })).toMatchObject({ name: '半沢 第2話.srt' })
  })
  it('by itself adds only what is surely right, and only once', async () => {
    const j = make()
    await j.setKey(KEY)
    const good = await add('Hanzawa Naoki - 02')
    expect(await j.auto(good.id)).toMatchObject({ name: '半沢直樹 第2話.srt' })
    expect(await j.auto(good.id)).toBeNull()
    for (const title of ['Hanzawa Naoki', 'Hanzawa Naoki - 09', 'Something Else - 02']) expect(await j.auto((await add(title)).id), title).toBeNull()
  })
  it('waits when Jimaku asks for it, and refuses files from elsewhere', async () => {
    const j = make()
    await j.setKey(KEY)
    const item = await add('Shirokuma Cafe - 02')
    reply = (u) => (u.pathname.endsWith('/files') ? Response.json([{ name: 'a.srt', url: 'https://example.com/a.srt', size: 1 }]) : undefined)
    await expect(j.add(item.id, { entry: 1, name: 'a.srt' })).rejects.toThrow("can't read")
    expect(calls.some((c) => c.url.includes('example.com'))).toBe(false)
    reply = () => new Response('{}', { status: 429, headers: { 'x-ratelimit-reset-after': '7.2' } })
    await expect(j.find(item.id, 'abc')).rejects.toThrow('8 seconds')
    const before = calls.length
    await expect(j.find(item.id, 'abcd')).rejects.toThrow('seconds')
    expect(calls).toHaveLength(before)
  })
})
