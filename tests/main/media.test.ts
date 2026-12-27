import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { matchSidecars } from '../../src/main/files'
import { parseProbe, pickAudio, planPlayback } from '../../src/main/media/probe'
import { ensureCanonicalWav, parseWav, wavHeader } from '../../src/main/media/wav'
import { mimeType } from '../../src/main/mime'
import { parseRange } from '../../src/main/range'

describe('Range', () => {
  it('follows RFC 9110', () => {
    expect(parseRange(null, 100)).toBeUndefined()
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 })
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=100-', 100)).toBeNull()
    expect(parseRange('bytes=-0', 100)).toBeNull()
    expect(parseRange('bytes=0-', 0)).toBeNull()
    for (const ignored of ['bytes=20-10', 'bytes=0-1,5-6', 'items=0-1', 'bytes=-', 'nonsense']) expect(parseRange(ignored, 100), ignored).toBeUndefined()
  })
  it('serves model and dictionary files as bytes', () => {
    expect(mimeType('/a/base.dat.gz')).toBe('application/octet-stream')
    expect(mimeType('swift.onnx')).toBe('application/octet-stream')
    expect(mimeType('ort.wasm')).toBe('application/wasm')
    expect(mimeType('ort.mjs')).toMatch(/^text\/javascript/)
  })
})

describe('WAV', () => {
  let dir: string
  beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'yokuyo-wav-'))))
  afterAll(() => rm(dir, { recursive: true, force: true }))
  const pcm = Buffer.from(Int16Array.from({ length: 16000 }, (_, i) => i % 100).buffer)

  it('writes a header that reads back', () => {
    const h = wavHeader(pcm.length)
    expect(h).toHaveLength(44)
    expect(parseWav(h, 44 + pcm.length)).toEqual({ formatTag: 1, channels: 1, sampleRate: 16000, bits: 16, dataOffset: 44, dataBytes: pcm.length })
  })
  it("removes ffmpeg's LIST chunk and repairs streamed sizes", async () => {
    const path = join(dir, 'list.wav')
    const head = wavHeader(pcm.length)
    const list = Buffer.from('LIST\x1a\0\0\0INFOISFT\x0e\0\0\0Lavf61.7.100\0\0', 'latin1')
    head.writeUInt32LE(0xffffffff, 40)
    await writeFile(path, Buffer.concat([head.subarray(0, 36), list, head.subarray(36), pcm]))
    expect(await ensureCanonicalWav(path)).toBe(1)
    const out = await readFile(path)
    expect(out.subarray(0, 44)).toEqual(wavHeader(pcm.length))
    expect(out.subarray(44).equals(pcm)).toBe(true)
    expect((await stat(path)).size).toBe(44 + pcm.length)
  })
  it('rejects other formats', async () => {
    const path = join(dir, 'stereo.wav')
    await writeFile(path, Buffer.concat([wavHeader(pcm.length, 44100, 2), pcm]))
    await expect(ensureCanonicalWav(path)).rejects.toThrow()
    expect(parseWav(Buffer.from('not a wav file'), 14)).toBeNull()
  })
})

const MKV = `Input #0, matroska,webm, from 'Show.mkv':
  Metadata:
    title           : Show 01
    ENCODER         : libebml
  Duration: 00:23:40.05, start: 0.000000, bitrate: 4839 kb/s
  Chapters:
    Chapter #0:0: start 0.000000, end 90.000000
      Metadata:
        title           : Opening
  Stream #0:0(jpn): Video: hevc (Main 10), yuv420p10le(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 23.98 fps, 23.98 tbr, 1k tbn (default)
  Stream #0:1(eng): Audio: ac3, 48000 Hz, 5.1(side), fltp, 448 kb/s (default)
      Metadata:
        title           : English 5.1
  Stream #0:2(jpn): Audio: aac (LC), 48000 Hz, stereo, fltp
      Metadata:
        title           : Commentary
  Stream #0:3(jpn): Audio: flac, 48000 Hz, stereo, s16
  Stream #0:4(eng): Subtitle: ass (ssa) (default) (forced)
      Metadata:
        title           : Signs & Songs
  Stream #0:5(jpn): Subtitle: hdmv_pgs_subtitle (pgssub), 1920x1080
  Stream #0:6(jpn): Subtitle: subrip (srt)
  Stream #0:7: Video: mjpeg (Baseline), yuvj420p(pc, bt470bg/unknown/unknown), 600x800, 90k tbr, 90k tbn (attached pic)
At least one output file must be specified`
const simple = (container: string, streams: string[]): string => `Input #0, ${container}, from 'x':\n  Duration: 00:00:10.00, start: 0.000000, bitrate: 1 kb/s\n${streams.map((s, i) => `  Stream #0:${i}[0x1](und): ${s} (default)`).join('\n')}`

describe('probing', () => {
  it("reads ffmpeg's description", () => {
    const p = parseProbe(MKV)!
    expect(p).toMatchObject({ title: 'Show 01', durationSec: 1420.05 })
    expect(p.video.map((v) => [v.codec, v.height, v.cover])).toEqual([['hevc', 1080, false], ['mjpeg', 800, true]])
    expect(p.subtitles).toEqual([{ index: 4, codec: 'ass', lang: 'en', title: 'Signs & Songs', forced: true }, { index: 6, codec: 'subrip', lang: 'ja', forced: false }])
    expect(pickAudio(p.audio)?.index).toBe(3)
    expect(parseProbe('x.txt: Invalid data found when processing input')).toBeNull()
  })
  it('decides between playing, repackaging and converting', () => {
    const plan = (container: string, ext: string, ...streams: string[]) => planPlayback(parseProbe(simple(container, streams))!, ext, true)
    const mp4 = 'mov,mp4,m4a,3gp,3g2,mj2'
    const h264 = 'Video: h264 (High) (avc1 / 0x31637661), yuv420p, 1280x720'
    const aac = 'Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo'
    expect(plan(mp4, '.mp4', h264, aac)).toEqual({ copy: 'none' })
    expect(plan('matroska,webm', '.webm', 'Video: vp9 (Profile 0), yuv420p, 1280x720', 'Audio: opus, 48000 Hz')).toEqual({ copy: 'none' })
    expect(plan('matroska,webm', '.mkv', h264, aac)).toMatchObject({ copy: 'remux', ext: 'mp4' })
    expect(plan(mp4, '.mp4', 'Video: hevc (Main) (hvc1 / 0x31637668), yuv420p, 1280x720', aac)).toMatchObject({ copy: 'transcode', ext: 'mp4' })
    expect(plan(mp4, '.mp4', h264, 'Audio: ac3 (ac-3 / 0x332D6361), 48000 Hz')).toMatchObject({ copy: 'transcode' })
    expect(plan('mp3', '.mp3', 'Audio: mp3 (mp3float), 44100 Hz')).toMatchObject({ copy: 'remux', ext: 'm4a' })
    expect(plan('ogg', '.opus', 'Audio: opus, 48000 Hz')).toEqual({ copy: 'none' })
    const show = planPlayback(parseProbe(MKV)!, '.mkv', true)
    expect(show).toMatchObject({ copy: 'transcode', ext: 'mp4' })
    expect('args' in show && show.args.slice(0, 4)).toEqual(['-map', '0:0', '-map', '0:3'])
  })
})

it('pairs subtitles with their video', () => {
  const names = ['Ep 1.mkv', 'Ep 1.en.srt', 'Ep 1.ja-JP.vtt', 'Ep 1.srt', 'Ep 10.srt', 'Ep 1.txt', 'EP 1.ass']
  expect(matchSidecars('/x/Ep 1.mkv', names)).toEqual(['Ep 1.ja-JP.vtt', 'EP 1.ass', 'Ep 1.srt', 'Ep 1.en.srt'])
})
