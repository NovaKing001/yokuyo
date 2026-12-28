import { createHash } from 'node:crypto'
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { Whisper, type WhisperProgress } from '../../src/main/whisper'
import { readGpu } from '../../src/main/whisper/gpu'
import { MODELS } from '../../src/main/whisper/models'
import { linesFrom, readTranscript, speechLine, timeWords, toFileTime, type HeardWord } from '../../src/main/whisper/transcript'

const speech = [
  'whisper_vad: vad_segment_info: orig_start: 0.83, orig_end: 1.98, vad_start: 0.00, vad_end: 1.15',
  'whisper_vad: vad_segment_info: orig_start: 2.98, orig_end: 4.48, vad_start: 1.35, vad_end: 2.85',
].map((l) => speechLine(l)!)
const seg = (tokens: [string, number, number?][]) => ({ text: tokens.map((t) => t[0]).join(''), offsets: { from: 0, to: 0 }, tokens: tokens.map(([text, t_dtw, p = 0.9]) => ({ text, t_dtw, p, offsets: { from: 0, to: 0 } })) })
const words = (list: [string, number][]): HeardWord[] => list.map(([text, start], i) => ({ text, start, end: list[i + 1]?.[1] ?? start + 0.3, p: 1 }))

describe('times from Whisper', () => {
  it('go back to the file through the pauses that were cut out', () => {
    expect(speechLine('whisper_vad: detected 2 speech segments')).toBeUndefined()
    expect(toFileTime(0.5, speech).t).toBeCloseTo(1.33)
    expect(toFileTime(1.18, speech).t).toBe(1.98)
    expect(toFileTime(1.33, speech).t).toBe(2.98)
    expect(toFileTime(2.0, speech).t).toBeCloseTo(3.63)
    expect(toFileTime(99, speech).t).toBe(4.48)
    expect(toFileTime(7, [])).toEqual({ t: 7, part: -1 })
  })
  it('make lines that follow the speech', () => {
    const t = readTranscript({ transcription: [seg([['[_BEG_]', 0], ['おはよう', 50], ['ございます', 105], ['。', 110]]), seg([['今日は', 180], ['いい', 200], ['天気', 240], ['ですね', 280]])] }, speech)
    expect(t.words.map((w) => w.text)).toEqual(['おはよう', 'ございます', '。', '今日は', 'いい', '天気', 'ですね'])
    // a word starts where the one before is over, or with the speech after a pause
    expect(t.words.map((w) => w.start)).toEqual([0.83, 1.33, 1.88, 2.98, 3.43, 3.63, 4.03])
    const lines = linesFrom(t)
    expect(lines.map((l) => l.text)).toEqual(['おはようございます。', '今日はいい天気ですね'])
    expect(lines[0].start).toBeCloseTo(0.78)
    expect(lines[0].end).toBeCloseTo(2.08)
    expect(lines[1].start).toBeCloseTo(2.93)
    expect(lines[1].end).toBeCloseTo(4.58)
    for (const l of lines) for (const w of l.words!) expect(w.end).toBeGreaterThanOrEqual(w.start)
  })
  it('leave out what nobody said', () => {
    const said = (json: unknown[]) => readTranscript({ transcription: json }, []).words.map((w) => w.text).join('|')
    expect(said([seg([['ご視聴ありがとうございました', 0, 0.4]])])).toBe('')
    expect(said([seg([['ご視聴ありがとうございました', 0, 0.95]])])).toBe('ご視聴ありがとうございました')
    expect(said(Array.from({ length: 6 }, (_, i) => seg([['はい', i * 100]])))).toBe('はい|はい')
    expect(said([seg([['え', 0, 0.1]])])).toBe('')
    expect(readTranscript({}, []).words).toEqual([])
    expect(linesFrom({ version: 1, words: [], speech: [] })).toEqual([])
  })
})

describe('timing the words of other subtitles', () => {
  const cue = { id: 'a', start: 10, end: 13, text: 'すみません、駅はどこですか。' }
  it('keeps the text and finds each word in it', () => {
    const { cues, timed } = timeWords([cue], words([['すみません', 10.1], ['駅', 11.2], ['は', 11.5], ['どこ', 11.7], ['ですか', 12.1]]))
    expect(timed).toBe(1)
    expect(cues[0].text).toBe(cue.text)
    expect(cues[0].words!.map((w) => [w.text, w.start])).toEqual([['すみません、', 10.1], ['駅', 11.2], ['は', 11.5], ['どこ', 11.7], ['ですか。', 12.1]])
  })
  it('leaves a line alone when Whisper heard something else, or it has times already', () => {
    expect(timeWords([cue], words([['全然', 10.1], ['違う', 11], ['話', 12]])).cues[0]).toBe(cue)
    expect(timeWords([cue], []).cues[0]).toBe(cue)
    const own = { ...cue, words: [{ text: 'すみません', start: 10, end: 11 }] }
    expect(timeWords([own], words([['すみません', 10.4], ['駅は', 11.2], ['どこですか', 11.7]])).cues[0]).toBe(own)
  })
  it('does not borrow words from the neighbors', () => {
    const next = { id: 'b', start: 13.1, end: 15, text: '駅はあちらです。' }
    const { cues } = timeWords([cue, next], words([['すみません', 10.1], ['駅は', 11.2], ['どこですか', 11.7], ['駅は', 13.2], ['あちら', 13.8], ['です', 14.4]]))
    expect(cues[1].words!.map((w) => w.start)).toEqual([13.2, 13.8, 14.4])
  })
})

describe('the model download', () => {
  let dir: string
  const real = { ...MODELS[0] }
  const body = Buffer.from('a model, more or less'.repeat(50))
  const said: WhisperProgress[] = []
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'yokuyo-whisper-'))
    MODELS[0].sha1 = createHash('sha1').update(body).digest('hex')
    said.length = 0
  })
  afterEach(async () => {
    MODELS[0].sha1 = real.sha1
    await rm(dir, { recursive: true, force: true })
  })
  const make = (fetch: (url: string, init?: RequestInit) => Promise<Response>) => new Whisper(dir, dir, dir, () => DEFAULT_SETTINGS, fetch, (p) => said.push(p))
  const serve = async (_url: string, init?: RequestInit): Promise<Response> => {
    const from = Number(/bytes=(\d+)-/.exec((init?.headers as Record<string, string>)?.range ?? '')?.[1] ?? 0)
    if (from >= body.length) return new Response(null, { status: 416 })
    return new Response(body.subarray(from), { status: from ? 206 : 200, headers: { 'content-length': String(body.length - from) } })
  }

  it('arrives whole, or not at all', async () => {
    const w = make(serve)
    expect((await w.status()).active).toBeUndefined()
    await w.install('small')
    expect(await readFile(join(dir, real.file))).toEqual(body)
    expect((await w.status()).active).toBe('small')
    expect(said.at(-1)).toEqual({ model: 'small', done: true })
    await w.remove('small')
    expect((await w.status()).active).toBeUndefined()

    MODELS[0].sha1 = 'other'
    await expect(w.install('small')).rejects.toThrow(/checksum/)
    expect(await stat(join(dir, `${real.file}.part`)).catch(() => null)).toBeNull()
    expect((await w.status()).active).toBeUndefined()
  })
  it('goes on where it stopped', async () => {
    const ranges: unknown[] = []
    const w = make((u, i) => { ranges.push((i?.headers as Record<string, string>).range); return serve(u, i) })
    await writeFile(join(dir, `${real.file}.part`), body.subarray(0, 300))
    expect((await w.status()).models[0].partBytes).toBe(300)
    await w.install('small')
    expect(ranges).toEqual(['bytes=300-'])
    expect(await readFile(join(dir, real.file))).toEqual(body)
    await rm(join(dir, real.file))
    await writeFile(join(dir, `${real.file}.part`), body)
    await w.install('small')
    expect(await readFile(join(dir, real.file))).toEqual(body)
  })
  it('starts over when the server ignores the range', async () => {
    await writeFile(join(dir, `${real.file}.part`), 'junk')
    await make(async () => new Response(body)).install('small')
    expect(await readFile(join(dir, real.file))).toEqual(body)
  })
  it('keeps what it has when it is stopped or cut off', async () => {
    const slow = make(async (_u, init) => new Response(new ReadableStream({
      start(c) { c.enqueue(body.subarray(0, 100)); init!.signal!.addEventListener('abort', () => c.error(new Error('aborted'))) },
    })))
    const running = slow.install('small')
    running.catch(() => undefined)
    while (!(await slow.status()).models[0].partBytes) await new Promise((r) => setTimeout(r, 5))
    await expect(slow.install('turbo')).rejects.toThrow(/still downloading/)
    await slow.cancelInstall()
    await expect(running).rejects.toThrow('Cancelled')
    expect((await slow.status()).models[0]).toMatchObject({ installed: false, partBytes: 100 })
  })
  it('gets its model for a job that needs one, and only stops the download that the job started', async () => {
    const seen: number[] = []
    const w = make(serve)
    await w.setUp(new AbortController().signal, (f) => seen.push(f))
    expect((await w.status()).active).toBe('small')
    expect(seen.length).toBeGreaterThan(0)
    await w.setUp(AbortSignal.abort(), () => undefined) // it is there: nothing to do or to stop
    await w.remove('small')

    const hanging = () => make(async (_u, init) => new Response(new ReadableStream({
      start(c) { c.enqueue(body.subarray(0, 100)); init!.signal!.addEventListener('abort', () => c.error(new Error('aborted'))) },
    })))
    const own = hanging()
    const stop = new AbortController()
    const job = own.setUp(stop.signal, () => undefined)
    while (!(await own.status()).downloading) await new Promise((r) => setTimeout(r, 5))
    stop.abort()
    await expect(job).rejects.toThrow('Cancelled')
    while ((await own.status()).downloading) await new Promise((r) => setTimeout(r, 5))

    const shared = hanging()
    const settingsPage = shared.install('small')
    settingsPage.catch(() => undefined)
    const leave = new AbortController()
    const waiting = shared.setUp(leave.signal, () => undefined)
    await new Promise((r) => setTimeout(r, 20))
    leave.abort()
    await expect(waiting).rejects.toThrow('Cancelled')
    expect((await shared.status()).downloading).toBe('small')
    await shared.cancelInstall()
  })
  it('says what is missing', async () => {
    await expect(make(serve).hear(new Uint8Array(10))).rejects.toThrow(/needs a model/)
    await writeFile(join(dir, real.file), body)
    await expect(make(serve).hear(new Uint8Array(10))).rejects.toThrow(/missing from this build/)
    await expect(make(async () => { throw new Error('offline') }).install('turbo')).rejects.toThrow(/internet connection/)
  })
})

describe('the graphics card', () => {
  const line = (i: number, name: string, uma: 0 | 1) => `ggml_vulkan: ${i} = ${name} | uma: ${uma} | fp16: 1 | matrix cores: none`
  it('is found in what the program says, one with its own memory first', () => {
    expect(readGpu(line(0, 'AMD Radeon RX 9060 XT (RADV GFX1200) (radv)', 0))).toEqual({ name: 'AMD Radeon RX 9060 XT' })
    expect(readGpu([line(0, 'Intel(R) Iris(R) Xe Graphics (ADL GT2) (Intel open-source Mesa driver)', 1), line(1, 'NVIDIA GeForce RTX 4060 (NVIDIA)', 0)].join('\n'))).toEqual({ name: 'NVIDIA GeForce RTX 4060', device: 1 })
    expect(readGpu(line(0, 'Intel(R) Iris(R) Xe Graphics (ADL GT2) (Intel open-source Mesa driver)', 1))).toEqual({ name: 'Intel(R) Iris(R) Xe Graphics' })
    expect(readGpu('ggml_vulkan: No devices found.\nload_backend: loaded CPU backend from x')).toBeUndefined()
    expect(readGpu('ggml_cuda_init: found 1 CUDA devices:\n  Device 0: NVIDIA GeForce RTX 3080, compute capability 8.6')).toEqual({ name: 'NVIDIA GeForce RTX 3080' })
  })

  describe.skipIf(process.platform === 'win32')('and a stand-in program', () => {
    let dir: string
    let settings = DEFAULT_SETTINGS
    beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-gpu-')); settings = DEFAULT_SETTINGS; await writeFile(join(dir, MODELS[0].file), 'x') })
    afterEach(() => rm(dir, { recursive: true, force: true }))
    /** `card`: what it says at the start; `works`: whether the card can do the job */
    const make = async (card: string, works = true) => {
      const program = join(dir, 'whisper-cli')
      await writeFile(program, `#!/bin/sh
echo '${card}' >&2
ng=; out=
case "$*" in *yokuyo-look*) exit 3 ;; esac
echo "$*" >> '${dir}/calls'
while [ $# -gt 0 ]; do case "$1" in -ng) ng=1 ;; -of) out=$2 ;; esac; shift; done
[ -n "$ng" ] || ${works} || { echo 'ErrorOutOfDeviceMemory' >&2; exit 10; }
echo '{"transcription":[]}' > "$out.json"
`)
      await chmod(program, 0o755)
      return new Whisper(dir, dir, dir, () => settings, async () => new Response(), () => undefined)
    }
    const calls = async () => (await readFile(join(dir, 'calls'), 'utf8')).trim().split('\n')
    const card = line(0, 'Test Card (driver)', 0)

    it('is used unless it is turned off', async () => {
      const w = await make(card)
      expect((await w.status()).gpu).toEqual({ state: 'on', name: 'Test Card' })
      await w.transcribe('a.wav')
      settings = { ...settings, whisperGpu: false }
      expect((await w.status()).gpu).toEqual({ state: 'off', name: 'Test Card' })
      await w.transcribe('a.wav')
      const [on, off] = await calls()
      expect(on).not.toMatch(/ -ng\b| -dev\b/)
      expect(off).toMatch(/ -ng\b/)
    })
    it('is chosen by number when it is not the first', async () => {
      await (await make(`${line(0, 'Inside (driver)', 1)}\n${line(1, 'Card (driver)', 0)}`)).transcribe('a.wav')
      expect((await calls())[0]).toMatch(/ -dev 1\b/)
    })
    it('gives way to the processor when there is none, or when it fails', async () => {
      const none = await make('ggml_vulkan: No devices found.')
      expect((await none.status()).gpu).toEqual({ state: 'none' })
      await none.transcribe('a.wav')
      expect((await calls()).at(-1)).toMatch(/ -ng\b/)

      const bad = await make(card, false)
      await bad.transcribe('a.wav')
      expect((await calls()).slice(1).map((c) => / -ng\b/.test(c))).toEqual([false, true])
      expect((await bad.status()).gpu).toEqual({ state: 'failed', name: 'Test Card' })
      await bad.transcribe('a.wav')
      expect(await calls()).toHaveLength(4) // the card isn't tried in vain again
      bad.retryGpu()
      expect((await bad.status()).gpu?.state).toBe('on')
    })
  })
})
