import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Library } from '../../src/main/library'
import { JellyfinClient, authHeader, entryOf, planStream, serverAddresses, soundsIn, titleOf, withoutKey, type JfSource } from '../../src/main/jellyfin/client'

const source = (Container: string, video: object, ...audio: object[]): JfSource => ({ Id: 'x', Container, MediaStreams: [{ Index: 0, Type: 'Video', ...video }, ...audio.map((a, i) => ({ Index: i + 1, Type: 'Audio', ...a }))] })

describe('the address of a server', () => {
  it('is understood however it is typed', () => {
    expect(serverAddresses('192.168.1.20:8096')).toEqual(['http://192.168.1.20:8096', 'https://192.168.1.20:8096'])
    expect(serverAddresses(' https://tv.example.org/jellyfin/web/#/home ')).toEqual(['https://tv.example.org/jellyfin'])
  })
  it('is refused when it is none, or holds a password', () => {
    for (const s of ['', 'my server', 'http://me:secret@tv.example.org']) expect(serverAddresses(s), s).toEqual([])
  })
})

describe('the key of the server', () => {
  it('is taken out of every address in a playlist', () => {
    const list = '#EXTM3U\nmain.m3u8?DeviceId=1&ApiKey=secret&Codec=h264\nhls/0.ts?ApiKey=secret\nhls/1.ts?api_key=secret&runtime=1\n#EXT-X-MAP:URI="init.mp4?a=1&ApiKey=secret"\n'
    const out = withoutKey(list)
    expect(out).not.toMatch(/secret|key/i)
    expect(out).toBe('#EXTM3U\nmain.m3u8?DeviceId=1&Codec=h264\nhls/0.ts\nhls/1.ts?runtime=1\n#EXT-X-MAP:URI="init.mp4?a=1"\n')
  })
  it('goes in the header, where nothing can break out of its quotes', () => {
    expect(authHeader({ deviceId: 'd"1', version: '1.10.0', token: 't' })).toBe('MediaBrowser Client="Yokuyo", Device="Computer", DeviceId="d%221", Version="1.10.0", Token="t"')
  })
  it('never follows the server to another address', async () => {
    let init: RequestInit | undefined
    const c = new JellyfinClient(async (_url, i) => { init = i; return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }) }, 'http://tv', () => 'auth')
    await c.raw('/System/Info')
    expect(init?.redirect).not.toBe('follow')
    expect(init?.redirect).toBeDefined()
  })
})

describe('how a video is played', () => {
  const h264 = { Codec: 'h264' }
  it('as it is when the app can, otherwise converted by the server', () => {
    expect(planStream(source('mov,mp4,m4a', h264, { Codec: 'aac' })).streaming).toBe('direct')
    expect(planStream(source('mkv', h264, { Codec: 'aac' })).streaming).toBe('hls')
    expect(planStream(source('mp4', { Codec: 'hevc' }, { Codec: 'aac' })).streaming).toBe('hls')
    expect(planStream(source('mp4', { Codec: 'h264', BitDepth: 10 }, { Codec: 'aac' })).streaming).toBe('hls')
    expect(planStream(source('mp4', h264, { Codec: 'ac3' })).streaming).toBe('hls')
  })
  it('in Japanese, and not with the commentary', () => {
    expect(planStream(source('mp4', h264, { Codec: 'aac', Language: 'eng', IsDefault: true }, { Codec: 'aac', Language: 'jpn', Title: 'Commentary' }, { Codec: 'aac', Language: 'jpn' }))).toEqual({ streaming: 'hls', audio: { index: 3, nth: 2 } })
    expect(planStream(source('mp4', h264, { Codec: 'aac', Language: 'jpn' }, { Codec: 'aac', Language: 'eng', IsDefault: true }))).toEqual({ streaming: 'direct', audio: { index: 1, nth: 0 } })
  })
})

describe('what the page shows', () => {
  const episode = { Id: 'e', Type: 'Episode', Name: 'The Station', SeriesName: 'Morning Walk', IndexNumber: 2, ParentIndexNumber: 1, MediaType: 'Video', RunTimeTicks: 600e7, UserData: { PlaybackPositionTicks: 150e7 } }
  it('names an episode after its show', () => {
    expect(titleOf(episode)).toBe('Morning Walk S01E02, The Station')
    expect(titleOf({ Id: 'm', Type: 'Movie', Name: 'Rainy Day' })).toBe('Rainy Day')
  })
  it('knows how far it was watched', () => {
    expect(entryOf(episode)).toMatchObject({ kind: 'media', title: 'Morning Walk', about: 'S01E02, 10 min', progress: 0.25, wide: true })
    expect(entryOf(episode, true)).toMatchObject({ title: 'The Station', about: 'Episode 2, 10 min' })
    expect(entryOf({ Id: 's', Type: 'Series', Name: 'Morning Walk', IsFolder: true, UserData: { UnplayedItemCount: 3 } })).toMatchObject({ kind: 'folder', about: '3 not watched' })
  })
})

describe('the sound for practicing', () => {
  it('is known to be one of several', () => {
    expect(soundsIn(source('mkv', {}, { Language: 'jpn' }))).toBe(1)
    expect(soundsIn(source('mkv', {}, { Language: 'eng' }, { Language: 'jpn' }))).toBe(2)
    expect(soundsIn(undefined)).toBe(2)
  })
  it('is fetched again when it may be the wrong one, once, with all that was heard in it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'yokuyo-jf-'))
    try {
      const lib = new Library(join(root, 'index.json'), join(root, 'lib'), () => undefined, () => ({ takeCount: 0 }), () => undefined)
      await lib.load()
      const work = await lib.workDir()
      const cue = { id: 'c1', start: 1, end: 2, text: '海辺', words: [{ text: '海辺', start: 1.1, end: 1.9 }] }
      const { id } = await lib.add(work, { title: 'Film', kind: 'video', durationSec: 9, source: { type: 'jellyfin', serverId: 's', itemId: 'i', sourceId: 'x', streaming: 'hls', audio: { index: 2, nth: 1 } }, subtitles: [{ label: 'Japanese', lang: 'ja', origin: 'jellyfin', cues: [cue] }] })
      expect(lib.uncheckedSounds('s')).toEqual([]) // nothing here yet
      const wav = join(root, 'a.wav')
      await writeFile(wav, 'english')
      await lib.putAnalysis(id, wav)
      expect(lib.uncheckedSounds('s')).toEqual([])
      // as 1.10.1 left it
      const file = join(root, 'lib', id, 'item.json')
      const { soundChecked: _s, ...old } = JSON.parse(await readFile(file, 'utf8'))
      old.subtitles[0].timed = true
      await writeFile(file, JSON.stringify(old))
      const next = new Library(join(root, 'index.json'), join(root, 'lib'), () => undefined, () => ({ takeCount: 0 }), () => undefined)
      await next.load()
      await next.saveAnalysis(id, { pitch: 1 })
      await next.saveTranscript(id, 'small', { version: 1 })
      expect(next.uncheckedSounds('other')).toEqual([])
      expect(next.uncheckedSounds('s').map((x) => x.id)).toEqual([id])
      await next.dropSound(id)
      expect(next.get(id)?.watchOnly).toBe(true)
      expect(await next.loadAnalysis(id)).toBeNull()
      expect(await next.loadTranscript(id, 'small')).toBeNull()
      const [line] = await next.cues(id, old.subtitles[0].id)
      expect(line).toEqual({ id: 'c1', start: 1, end: 2, text: '海辺' })
      expect(next.uncheckedSounds('s')).toEqual([])
      await writeFile(wav, 'japanese')
      await next.putAnalysis(id, wav)
      expect(next.get(id)?.watchOnly).toBeUndefined()
      expect(next.uncheckedSounds('s')).toEqual([])
    } finally { await rm(root, { recursive: true, force: true }) }
  })
})
