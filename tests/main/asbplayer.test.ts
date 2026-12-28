import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { AsbStatus } from '../../src/shared/types'
import { Asbplayer, nameOf } from '../../src/main/asbplayer'
import { Collector } from '../../src/main/asbplayer/collect'
import { isAt, linesOf, momentFor, placeIn, readCard, readCues, type RawCue } from '../../src/main/asbplayer/lines'
import { mayConnect } from '../../src/main/asbplayer/link'
import { Library } from '../../src/main/library'
import { Ffmpeg } from '../../src/main/media/ffmpeg'
import { wavHeader } from '../../src/main/media/wav'
import { lineAt } from '../../src/renderer/src/asbplayer/current'

const ORIGIN = 'chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab'
const cue = (text: string, start: number, end: number, track = 0): RawCue => ({ text, start, end, track })

it('lets only browser extensions connect', () => {
  const ask = (origin?: string, host = '127.0.0.1:8766', url = '/ws') => mayConnect({ headers: { origin, host }, url })
  expect(ask(ORIGIN)).toBe(true)
  expect(ask('moz-extension://2c127fa4-62c7-7e4f-90e5-472b45eecfdc', 'localhost:8766')).toBe(true)
  for (const o of [undefined, 'null', 'https://example.com', 'http://127.0.0.1:8766', 'https://chrome-extension.example.com', 'chrome-extension://a.example.com/']) expect(ask(o)).toBe(false)
  expect(ask(ORIGIN, 'evil.example:8766')).toBe(false)
  expect(ask(ORIGIN, undefined, '/other')).toBe(false)
})

it('takes the Japanese track and puts the translation next to it', () => {
  const { lines, track } = linesOf([cue('Good morning.', 1000, 3000, 0), cue('おはようございます', 1100, 2900, 1), cue('そうですか', 4000, 5000, 1), cue('Bye.', 8000, 9000, 0)])
  expect(track).toBe(1)
  expect(lines.map((l) => [l.text, l.translation])).toEqual([['おはようございます', 'Good morning.'], ['そうですか', undefined]])
  expect(readCues([{ text: '<i>そうですか</i>', start: 1, end: 2, track: 0 }, { text: 'x', start: 2, end: 1 }, null])).toEqual([cue('そうですか', 1, 2)])
  expect(linesOf([]).lines).toEqual([])
})

it('looks for a moment at which asbplayer records the wanted line', () => {
  const cues = [cue('まえのことば', 0, 1500), cue('つぎのことば', 1200, 3000)]
  const line = linesOf(cues).lines[1]
  const t = momentFor(cues, line)
  expect(t).toBeGreaterThan(1500)
  expect(isAt(cues, line, t)).toBe(true)
  expect(isAt(cues, line, 1300)).toBe(false)
})

it('finds the line in the recording and refuses another one', () => {
  const card = readCard({ id: 'x', subtitle: cue('あ', 10_000, 12_000), audio: { base64: 'AA==', extension: 'webm', paddingStart: 500, paddingEnd: 500, playbackRate: 1 } })!
  expect(placeIn({ start: 10_000, end: 12_000 }, card, 3)).toEqual({ start: 0.3, end: 2.6 })
  expect(placeIn({ start: 40_000, end: 42_000 }, card, 3)).toBeNull()
  expect(readCard({ id: 'x', subtitle: {}, audio: { extension: '../../x', playbackRate: 0 } })!.audio).toMatchObject({ extension: 'webm', playbackRate: 1, base64: '' })
  expect(readCard({ id: 4 })).toBeNull()
})

it('names a video after its subtitles when the title only says which site it is', () => {
  expect(nameOf('Netflix', '深夜食堂 1.srt')).toBe('深夜食堂 1')
  expect(nameOf('(3) 町歩き - YouTube', 'ja.srt')).toBe('町歩き')
  expect(nameOf('', '')).toBe('Video')
})

it('follows the video, also over pauses and overlapping lines', () => {
  const l = (start: number, end: number) => ({ key: `${start}`, text: 'あ', start, end })
  const lines = [l(1, 5), l(2, 3), l(8, 9)]
  expect([0, 1, 2.5, 4, 7, 8.5].map((t) => lineAt(lines, t))).toEqual([-1, 0, 1, 0, 1, 2])
})

// ───── with a stand-in for the extension ─────
let dir: string
let library: Library
let asb: Asbplayer
let port: number
let now: AsbStatus
const open: WebSocket[] = []

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asb-'))
  library = new Library(join(dir, 'library.json'), join(dir, 'library'), () => undefined, () => ({ takeCount: 0 }), () => {})
  await library.load()
  asb = new Asbplayer(new Collector(library, new Ffmpeg(async () => ffmpegPath as unknown as string)), (s) => { now = s })
  port = 20_000 + Math.floor(Math.random() * 30_000)
  await asb.apply(true, port)
})
afterEach(async () => {
  open.splice(0).forEach((s) => s.terminate())
  await asb.close()
  await rm(dir, { recursive: true, force: true })
})

/** One second of a tone for each second asked for. */
function tone(sec: number, level = 0.4): string {
  const pcm = Buffer.alloc(Math.round(sec * 16000) * 2)
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(Math.sin((i / 16000) * 2 * Math.PI * 200) * level * 32767), i * 2)
  return Buffer.concat([wavHeader(pcm.length), pcm]).toString('base64')
}
const until = async (f: () => unknown) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)) }

const SUBS = [cue('おはようございます', 1000, 3000), cue('いい天気ですね', 4000, 5500), cue('Good morning', 1000, 3000, 1), cue('What is the weather like? It is nice', 4000, 5500, 1)]
async function extension(o: { old?: boolean; level?: number; error?: number; picture?: () => string | undefined; front?: () => boolean } = {}) {
  const calls: { method: string; params: Record<string, unknown> }[] = []
  const cards: Record<string, unknown>[] = []
  let at = 0
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN })
  open.push(socket)
  const answer: Record<string, (p: any) => unknown> = {
    'get-bound-media': () => ({ media: [{ id: 'm1', type: 'streaming', title: 'テスト動画 - YouTube', loadedSubtitles: [{ trackNumber: 0, fileName: 'a.srt' }], active: o.front?.() ?? true }] }),
    'get-subtitles': () => ({ subtitles: SUBS }),
    'seek-timestamp': (p) => { at = p.timestamp * 1000; return {} },
    'get-playback-state': () => ({ playbackState: { currentTimeMs: at, paused: true, playbackRate: 1, subtitlesRevision: 1, sampledAt: 0 } }),
    'mine-subtitle': (p) => {
      const s = SUBS.find((c) => at >= c.start && at < c.end)
      if (!s) return { published: true }
      const old = cards.findIndex((c) => c.id === p.asbplayerCardId)
      if (old >= 0) cards.splice(old, 1)
      cards.push({ id: p.asbplayerCardId, subtitle: s, audio: { base64: tone((s.end - s.start) / 1000 + 0.5, (o.level ?? 0.4) * (1 - calls.length / 1000)), extension: 'webm', paddingStart: 0, paddingEnd: 500, playbackRate: 1, ...(o.error ? { error: o.error, base64: '' } : {}) }, ...(o.picture ? { image: { base64: o.picture() ?? '', extension: 'jpeg' } } : {}) })
      return { published: true }
    },
    'get-mining-history': (p) => ({ cards: cards.filter((c) => !p.filter?.cardIds || p.filter.cardIds.includes(c.id)).slice(-p.limit) }),
  }
  socket.on('message', (d) => {
    if (String(d) === 'PONG') return
    const { id, method, params } = JSON.parse(String(d))
    calls.push({ method, params })
    if (o.old) return
    socket.send(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'rpc.discover' ? { methods: Object.keys(answer).map((name) => ({ name })) } : answer[method](params) }))
  })
  await until(() => now?.connected)
  return { calls, cards, socket }
}

it('records lines into one growing recording, without an Anki card', async () => {
  const { calls } = await extension()
  expect(now).toMatchObject({ connected: true, follows: true })
  const [video] = await asb.videos()
  expect(video).toMatchObject({ title: 'テスト動画', subtitles: true })
  const lines = await asb.lines(video.id)
  expect(lines.map((l) => l.taken)).toEqual([undefined, undefined])

  const first = await asb.take(video.id, lines[0].key)
  const second = await asb.take(video.id, lines[1].key)
  expect(second.mediaId).toBe(first.mediaId)
  expect(second.at).toBeCloseTo(2.5 + 0.6, 1)
  const item = library.get(first.mediaId)!
  expect(item.durationSec).toBeCloseTo(2.5 + 0.6 + 2, 1)
  const cues = await library.cues(item.id, item.activeSubtitleId!)
  expect(cues.map((c) => c.text)).toEqual(['おはようございます', 'いい天気ですね'])
  expect((await library.cues(item.id, item.translationSubtitleId!)).map((c) => c.text)).toEqual(['Good morning', 'What is the weather like? It is nice'])
  const wav = await readFile(library.filePath(item.id, 'analysis.wav')!)
  expect(wav.length).toBe(44 + wav.readUInt32LE(40))
  expect(wav.length / 32000).toBeCloseTo(item.durationSec, 1)

  const mined = calls.filter((c) => c.method === 'mine-subtitle')
  expect(mined.map((c) => [c.params.postMineAction, c.params.forceCapture])).toEqual([[0, ['audio', 'image']], [0, ['audio', 'image']]])
  expect((await asb.lines(video.id)).map((l) => l.taken)).toEqual([true, true])
  // again: nothing is recorded twice unless asked for
  expect(await asb.take(video.id, lines[0].key)).toEqual(first)
  const anew = await asb.take(video.id, lines[0].key, true)
  expect(anew.at).toBeGreaterThan(second.at)
  expect(await library.cues(item.id, item.activeSubtitleId!)).toHaveLength(2)
  expect(await asb.take(video.id, lines[0].key)).toEqual(anew)
})

it('keeps a picture and the time in the video for each line', async () => {
  const ff = new Ffmpeg(async () => ffmpegPath as unknown as string)
  const big = join(dir, 'big.jpg')
  await ff.exec(['-f', 'lavfi', '-i', 'color=red:s=1280x720', '-frames:v', '1', '-update', '1', big])
  const jpeg = (await readFile(big)).toString('base64')
  // a good one, none at all, and one that can't be read
  const pictures = [jpeg, undefined, 'bm90IGEgcGljdHVyZQ==']
  await extension({ picture: () => pictures.shift() })
  const [video] = await asb.videos()
  const lines = await asb.lines(video.id)
  const first = await asb.take(video.id, lines[0].key)
  const second = await asb.take(video.id, lines[1].key)
  const folder = dirname(library.filePath(first.mediaId, 'analysis.wav')!)
  const shots = async () => JSON.parse(await readFile(join(folder, 'shots.json'), 'utf8'))
  const had = await shots()
  expect(had).toMatchObject([{ start: first.at, at: 1, file: expect.stringMatching(/^shots\/[\w-]+\.jpg$/) }, { start: second.at, at: 4 }])
  expect(had[1].file).toBeUndefined()
  const picture = await readFile(join(folder, had[0].file))
  const sof = picture.indexOf(Buffer.from([0xff, 0xc0]))
  expect(picture.readUInt16BE(sof + 5)).toBe(640)
  // recorded again: the entry is replaced and the old picture goes
  const anew = await asb.take(video.id, lines[0].key, true)
  const now = await shots()
  expect(now).toMatchObject([{ at: 4 }, { start: anew.at, at: 1 }])
  expect(now[1].file).toBeUndefined()
  expect(await readdir(join(folder, 'shots'))).toEqual([])
})

it('adds new lines to subtitles that were split by hand as well', async () => {
  await extension()
  const [video] = await asb.videos()
  const lines = await asb.lines(video.id)
  const { mediaId } = await asb.take(video.id, lines[0].key)
  const [line] = await library.cues(mediaId, library.get(mediaId)!.activeSubtitleId!)
  const mid = (line.start + line.end) / 2
  const { trackId } = await library.saveCues(mediaId, 'Edited', 'ja', [{ ...line, id: 'n1', end: mid, text: 'おはよう' }, { ...line, id: 'n2', start: mid, text: 'ございます' }])
  await library.update(mediaId, { activeSubtitleId: trackId })
  await asb.take(video.id, lines[1].key)
  const texts = async () => (await library.cues(mediaId, trackId)).map((c) => c.text)
  expect(await texts()).toEqual(['おはよう', 'ございます', 'いい天気ですね'])
  expect((await asb.lines(video.id)).map((l) => l.taken)).toEqual([true, true])
  // recorded again: both halves make room for the new line
  await asb.take(video.id, lines[0].key, true)
  expect(await texts()).toEqual(['いい天気ですね', 'おはようございます'])
})

it('keeps no picture when another tab is in front', async () => {
  let front = false
  const { calls } = await extension({ front: () => front, picture: () => { front = false; return 'AAAA' } })
  const [video] = await asb.videos()
  const lines = await asb.lines(video.id)
  const { mediaId } = await asb.take(video.id, lines[0].key)
  front = true // and then another tab is opened while the line is recorded
  await asb.take(video.id, lines[1].key)
  expect(calls.filter((c) => c.method === 'mine-subtitle').map((c) => c.params.forceCapture)).toEqual([['audio'], ['audio', 'image']])
  const folder = dirname(library.filePath(mediaId, 'analysis.wav')!)
  expect(JSON.parse(await readFile(join(folder, 'shots.json'), 'utf8')).map((s: { file?: string }) => s.file)).toEqual([undefined, undefined])
  expect(await readdir(folder)).not.toContain('shots')
})

it('takes what was mined in asbplayer', async () => {
  const { cards } = await extension()
  cards.push({ id: 'c1', subtitle: SUBS[0], url: 'https://www.example.com/x', audio: { base64: tone(2.5), extension: 'webm', paddingStart: 0, paddingEnd: 500, playbackRate: 0.5 } }, { id: 'c2', subtitle: SUBS[1] })
  expect(await asb.mined()).toEqual([{ id: 'c1', text: 'おはようございます', site: 'example.com' }])
  const { mediaId } = await asb.takeMined('c1')
  expect(library.get(mediaId)!.durationSec).toBeCloseTo(1.25, 1) // half speed is undone
})

it('says what is wrong when no sound comes', async () => {
  await extension({ level: 0 })
  const [v] = await asb.videos()
  const [line] = await asb.lines(v.id)
  await expect(asb.take(v.id, line.key)).rejects.toThrow(/silent/)
  expect(library.list()).toEqual([])
})

it('says so when the site protects its sound', async () => {
  await extension({ error: 1 })
  const [v] = await asb.videos()
  const [line] = await asb.lines(v.id)
  await expect(asb.take(v.id, line.key)).rejects.toThrow(/protects/)
})

it('answers a ping, drops everything unasked for, and notices a lost connection', async () => {
  const { socket } = await extension()
  const said: string[] = []
  socket.on('message', (d) => said.push(String(d)))
  for (const m of ['nonsense', '[]', 'null', '{"jsonrpc":"2.0","id":"x","method":"library.remove","params":{}}', '{"id":"made-up","result":{}}', 'PING']) socket.send(m)
  await until(() => said.length)
  expect(said).toEqual(['PONG'])
  socket.terminate()
  await until(() => !now.connected)
  expect(now.connected).toBe(false)
  await expect(asb.videos()).rejects.toThrow(/isn’t connected/)
})

it('refuses web pages and says when the port is taken', async () => {
  const page = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://example.com' })
  const error = await new Promise<Error>((r) => page.on('error', r))
  expect(error.message).toMatch(/403/)
  const status = await new Promise((r) => request({ port, host: '127.0.0.1' }, (res) => { res.resume(); r(res.statusCode) }).end())
  expect(status).toBe(404)
  const other = new Asbplayer(undefined as never, () => {})
  await other.apply(true, port)
  expect(other.status().error).toMatch(/already using port/)
  await asb.apply(false, port)
  await other.apply(true, port)
  expect(other.status().error).toBeUndefined()
  await other.close()
})
