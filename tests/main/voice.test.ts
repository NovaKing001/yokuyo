import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Lessons } from '../../src/main/lessons'
import { parseWav, wavHeader } from '../../src/main/media/wav'
import { Voice } from '../../src/main/voice'
import { FILES, unzip } from '../../src/main/voice/files'
import { cleanWord, joinSpeech, saidMorae, sentences, spelledWord, withAccents, wordPhrase, wordText, type AccentPhrase } from '../../src/main/voice/speech'

const phrase = (kana: string, accent: number): AccentPhrase => ({ moras: [...kana].map((text) => ({ text })), accent })

/** The smallest zip there is: one packed file. */
function zipOf(name: string, body: Buffer): Buffer {
  const packed = deflateRawSync(body)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(packed.length, 20)
  central.writeUInt16LE(name.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt32LE(30 + name.length + packed.length, 16)
  return Buffer.concat([local, Buffer.from(name), packed, central, Buffer.from(name), end])
}

describe('a typed text', () => {
  it('is cut into sentences', () => {
    expect(sentences('今日はいい天気ですね。散歩に行きますか？はい！！\n「そうです。」もう一つ')).toEqual(['今日はいい天気ですね。', '散歩に行きますか？', 'はい！！', '「そうです。」', 'もう一つ'])
    expect(sentences('。。！ \n…')).toEqual([])
  })
  it('keeps the accents of the voice, high and low', () => {
    const show = (a: number) => saidMorae([phrase('アイウエ', a)]).map((m) => (m.high ? 'H' : 'L') + (m.dropAfter ? '|' : '')).join('')
    expect([1, 2, 3, 4].map(show)).toEqual(['H|LLL', 'LH|LL', 'LHH|L', 'LHHH'])
    expect(saidMorae([phrase('ハ', 1)])).toEqual([{ kana: 'ハ', high: true }])
  })
  it('takes accents of its own only when they fit', () => {
    const p = [phrase('アイウ', 1), phrase('エオ', 2)]
    expect(withAccents(p, [3, 1])?.map((x) => x.accent)).toEqual([3, 1])
    for (const bad of [undefined, [1], [0, 1], [4, 1], [1.5, 1]]) expect(withAccents(p, bad)).toBeNull()
  })
  it('becomes one recording with a line for each sentence', () => {
    const say = (seconds: number, level: number) => {
      const pcm = new Int16Array(seconds * 24000).fill(level)
      return Buffer.concat([wavHeader(pcm.byteLength, 24000), Buffer.from(pcm.buffer)])
    }
    const { wav, cues, durationSec } = joinSpeech([{ text: 'あ', wav: say(1, 5000), said: [] }, { text: 'い', wav: say(0.5, 9000), said: [] }])
    expect(cues.map((c) => [c.text, c.start, c.end])).toEqual([['あ', 0.15, 1.15], ['い', 1.75, 2.25]])
    expect(durationSec).toBeCloseTo(2.4)
    expect(parseWav(wav, wav.length)?.dataBytes).toBe(2.4 * 48000)
    expect(wav.readInt16LE(44)).toBe(0)
    expect(wav.readInt16LE(44 + 2 * 24000 * 1.8)).toBe(19660)
  })
})

describe('a single word', () => {
  const phrase = (text: string, accent: number): AccentPhrase => ({ moras: text.split(' ').map((t) => ({ text: t, vowel: 'a', vowel_length: 0.1, pitch: 5 })), accent, pause_mora: null }) as unknown as AccentPhrase
  it('is said with the accent of the dictionary', () => {
    const hashi = cleanWord({ word: '橋', kana: 'はし', accent: 2, particle: true })
    expect([wordText(hashi), spelledWord(hashi)]).toEqual(['橋が', 'ハシガ'])
    expect(wordPhrase(hashi, [phrase('ハ シ ガ', 1)], [])![0].accent).toBe(2)
    // never falls: for the voice that is an accent on the last kana
    expect(wordPhrase({ ...hashi, accent: 0 }, [phrase('ハ シ ガ', 1)], [])![0].accent).toBe(3)
  })
  it('is spelled out when the voice reads the kanji another way', () => {
    const word = cleanWord({ word: '市場', kana: 'しじょう', accent: 0, particle: false })
    expect(wordPhrase(word, [phrase('イ チ バ', 1)], [phrase('シ ジョ オ', 1)])![0].moras.map((m) => m.text)).toEqual(['シ', 'ジョ', 'オ'])
    expect(wordPhrase(word, [phrase('イ チ バ', 1)], [])).toBeNull()
  })
  it('must be kana', () => {
    expect(() => cleanWord({ word: 'x', kana: 'abc', accent: 0, particle: false })).toThrow()
    expect(cleanWord({ word: '橋', kana: 'はし', accent: 9, particle: false }).accent).toBe(0)
  })
})

describe('the voice', () => {
  let dir: string
  let served: Map<string, Buffer>
  let asked: string[]
  const real = FILES.map((f) => ({ ...f }))
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'yokuyo-voice-'))
    served = new Map()
    asked = []
    for (const f of FILES) {
      let body: Buffer = Buffer.from(`the voices ${f.name}`)
      if (f.name.endsWith('.zip')) body = zipOf(Object.keys(f.unpack!)[0], Buffer.from('library'))
      else if (f.unpack) {
        const top = join(dir, f.name.split('.')[0])
        for (const path of Object.keys(f.unpack)) {
          await mkdir(join(top, path, f.name === 'dict.tgz' ? '' : '..'), { recursive: true })
          await writeFile(f.name === 'dict.tgz' ? join(top, path, 'sys.dic') : join(top, path), path)
        }
        // the archives of the app name their files without a leading ./
        execFileSync('tar', ['-czf', f.name, '-C', f.name.split('.')[0], ...(await readdir(top))], { cwd: dir })
        body = await readFile(join(dir, f.name))
      }
      f.sha256 = createHash('sha256').update(body).digest('hex')
      if (f.name.endsWith('.zip')) f.unpack = Object.fromEntries(Object.entries(f.unpack!).slice(0, 1))
      served.set(f.url, body)
    }
  })
  afterEach(async () => {
    FILES.forEach((f, i) => Object.assign(f, real[i]))
    await rm(dir, { recursive: true, force: true })
  })
  const fetch = async (url: string) => { asked.push(url); return new Response(new Uint8Array(served.get(url)!)) }
  const make = (get: typeof fetch = fetch) => new Voice(join(dir, 'program'), join(dir, 'voice'), get, () => undefined)

  /** Speaks the protocol of native/voice.c without VOICEVOX. */
  const program = async (body: string) => {
    await mkdir(join(dir, 'program'), { recursive: true })
    const path = join(dir, process.platform === 'win32' ? 'program/yokuyo-voice.exe' : 'program/yokuyo-voice')
    await writeFile(path, `#!${process.execPath}\n${body}`)
    await chmod(path, 0o755)
  }
  const TALKS = `
    const out = (how, b) => { b = Buffer.from(b); process.stdout.write(how + ' ' + b.length + '\\n'); process.stdout.write(b) }
    let all = Buffer.alloc(0)
    out('ok', '')
    process.stdin.on('data', (d) => {
      all = Buffer.concat([all, d])
      for (;;) {
        const nl = all.indexOf(10); if (nl < 0) return
        const [what, style, n] = all.toString('latin1', 0, nl).split(' ')
        if (all.length < nl + 1 + +n) return
        const body = all.toString('utf8', nl + 1, nl + 1 + +n)
        all = all.subarray(nl + 1 + +n)
        if (body.includes('crash')) process.exit(3)
        if (what === 'phrases') body.includes('xx') ? out('error', 'no') : out('ok', JSON.stringify([{ moras: [...body].map((text) => ({ text })), accent: 1 }]))
        else if (what === 'pitch') out('ok', body)
        else { const h = Buffer.alloc(44 + 480); h.write('RIFF', 0); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(480, 40); out('ok', h) }
      }
    })
    process.stdin.on('end', () => process.exit())`

  it('is downloaded, unpacked and removed', async () => {
    await program(TALKS)
    const v = make()
    expect(await v.status()).toMatchObject({ ok: true, installed: false, partBytes: 0 })
    await v.install()
    expect((await v.status()).installed).toBe(true)
    const at = (n: string) => readFile(join(dir, 'voice/nemo-0.17', n), 'utf8')
    const inFolder = (file: string, from: RegExp) => Object.entries(real.find((f) => f.name === file)!.unpack!).find(([k]) => from.test(k))![1]
    expect(await at(inFolder('core.zip', /\/lib\//))).toBe('library')
    expect(await at(inFolder('runtime.tgz', /\/lib\//))).toContain('onnxruntime')
    expect(await at('dict/sys.dic')).toContain('open_jtalk')
    expect(await at('voice.vvm')).toContain('voices')
    expect(await stat(join(dir, 'voice/download')).catch(() => null)).toBeNull()
    await v.install() // nothing left to do
    expect(asked.length).toBe(4)
    await v.remove()
    expect((await v.status()).installed).toBe(false)
  })
  it('goes on with the files that are missing', async () => {
    let down = true
    const v = make(async (url) => { if (down && url.endsWith('.vvm')) throw new Error('offline'); return fetch(url) })
    await expect(v.install()).rejects.toThrow(/couldn't reach github.com to download the voice/)
    expect((await v.status()).partBytes).toBeGreaterThan(0)
    down = false
    await v.install()
    expect((await v.status()).installed).toBe(true)
    expect(asked.length).toBe(4)
  })
  it('throws away a file that is not the published one', async () => {
    served.set(FILES[0].url, Buffer.from('something else'))
    await expect(make().install()).rejects.toThrow(/checksum/)
  })
  // Windows starts no scripts as programs; scripts/check-app.mjs has the real one speak there
  it.skipIf(process.platform === 'win32')('reads, speaks, and survives a crash', async () => {
    await program(TALKS)
    const v = make()
    await expect(v.read('あ', 1)).rejects.toThrow(/Download the voice/)
    await v.install()
    expect(await v.read('あい。xx。うえ', 1)).toEqual([{ text: 'あい。', phrases: [{ morae: ['あ', 'い', '。'], accent: 1 }] }, { text: 'うえ', phrases: [{ morae: ['う', 'え'], accent: 1 }] }])
    const said = await v.say('うえ', 1, [[2]])
    expect(said.accents).toEqual([[2]])
    expect(said.cues[0].said).toEqual([{ kana: 'う', high: false }, { kana: 'え', high: true }])
    expect((await v.say('うえ', 1, [[7]])).accents).toEqual([[1]])
    await expect(v.read('xx', 1)).rejects.toThrow(/nothing to say/)
    await expect(v.read('あ'.repeat(301), 1)).rejects.toThrow(/too long/)
    await expect(v.read('crash', 1)).rejects.toThrow(/stopped unexpectedly/)
    expect((await v.read('あ', 1)).length).toBe(1)
    v.close()
  })
  it('says so when it cannot start', async () => {
    const v = make()
    await v.install()
    await expect(v.read('あ', 1)).rejects.toThrow(/missing from this build/)
    await program(`process.stdout.write('error 6\\nbroken'); process.exit(1)`)
    await expect(v.read('あ', 1)).rejects.toThrow(/couldn't be started/)
  })
  it('zip: names what is missing', () => {
    expect(unzip(zipOf('a.txt', Buffer.from('hello')), 'a.txt').toString()).toBe('hello')
    expect(() => unzip(zipOf('a.txt', Buffer.from('hello')), 'b.txt')).toThrow(/b.txt/)
  })
})

it('lesson answers are kept, and a damaged line costs only itself', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yokuyo-lessons-'))
  const file = join(dir, 'lessons.jsonl')
  const a = new Lessons(file)
  await a.load()
  await a.save({ lesson: 'two', clip: 'k045', right: true })
  await writeFile(file, `${await readFile(file, 'utf8')}{"lesson":\n`)
  await a.save({ lesson: 'two', clip: 'k046', right: false })
  const b = new Lessons(file)
  await b.load()
  expect(b.answers().map((x) => [x.clip, x.right])).toEqual([['k045', true], ['k046', false]])
  await rm(dir, { recursive: true, force: true })
})
