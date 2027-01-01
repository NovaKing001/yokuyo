import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { move } from '../move'
import { MAX_TEXT } from '@shared/voices'
import type { VoiceSentence, VoiceStatus, VoiceWord } from '@shared/types'
import { fetchFile, type Fetch } from '../download'
import { CancelledError, UserError } from '../errors'
import { cleanEnv, isExecutable, killTree, run, track } from '../proc'
import { FILES, TOTAL_BYTES, unzip } from './files'
import { audioQuery, joinSpeech, phraseView, saidMorae, sentences, spelledWord, withAccents, wordPhrase, wordText, type AccentPhrase } from './speech'

const PROGRAM = process.platform === 'win32' ? 'yokuyo-voice.exe' : 'yokuyo-voice'
/** Changes with the files in it, so that a newer app fetches what it needs. */
const FOLDER = 'nemo-0.17'
const IDLE_MS = 3 * 60_000
const SLOW_MS = 60_000

interface Waiting { resolve(body: Buffer): void; reject(e: Error): void }

/** The program that speaks, kept open between requests because the start takes longest. */
class Speaker {
  readonly ready: Promise<Buffer>
  private readonly child: ChildProcess
  private readonly waiting: Waiting[] = []
  private got: Buffer[] = []
  private size = 0
  private log = ''
  closed = false

  constructor(program: string, folder: string) {
    this.child = spawn(program, [folder], { env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' })
    track(this.child)
    this.child.stdout!.on('data', (b: Buffer) => {
      this.got.push(b)
      this.size += b.length
      this.take()
    })
    this.child.stderr!.setEncoding('utf8').on('data', (s: string) => (this.log = (this.log + s).slice(-4000)))
    this.child.stdin!.on('error', () => undefined) // told by 'close' as well
    this.child.on('error', (e) => this.end(e.message))
    this.child.on('close', () => this.end())
    this.ready = this.next()
    this.ready.catch(() => undefined)
  }

  private next = (): Promise<Buffer> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => this.stop(), SLOW_MS)
    const done = <T>(f: (v: T) => void) => (v: T): void => { clearTimeout(timer); f(v) }
    this.waiting.push({ resolve: done(resolve), reject: done(reject) })
  })

  /** "ok 12\n" and then 12 bytes */
  private take(): void {
    for (;;) {
      const all = this.got.length === 1 ? this.got[0] : Buffer.concat(this.got)
      this.got = [all]
      const nl = all.indexOf(10)
      if (nl < 0) return
      const [how, count] = all.toString('latin1', 0, nl).split(' ')
      const end = nl + 1 + Number(count)
      if (this.size < end) return
      const body = Buffer.from(all.subarray(nl + 1, end))
      this.got = [all.subarray(end)]
      this.size -= end
      const w = this.waiting.shift()
      if (how === 'ok') w?.resolve(body)
      else w?.reject(new Error(body.toString('utf8')))
    }
  }

  private end(why = ''): void {
    this.closed = true
    for (const w of this.waiting.splice(0)) w.reject(new UserError('The voice stopped unexpectedly. Try again.', `${why}\n${this.log}`))
  }

  ask(what: 'phrases' | 'pitch' | 'speak', style: number, body: string): Promise<Buffer> {
    const bytes = Buffer.from(body)
    const answer = this.next()
    this.child.stdin!.write(Buffer.concat([Buffer.from(`${what} ${style} ${bytes.length}\n`), bytes]))
    return answer
  }
  stop(): void {
    this.closed = true
    killTree(this.child)
  }
}

/** VOICEVOX with the voices of VOICEVOX Nemo: downloaded on request, and then on this computer only. */
export class Voice {
  private download?: { abort: AbortController; running: Promise<void> }
  private speaker?: Speaker
  private queue: Promise<unknown> = Promise.resolve()
  private idle?: NodeJS.Timeout
  constructor(
    private readonly programDir: string,
    private readonly dir: string,
    private readonly fetch: Fetch,
    private readonly onProgress: (p: { progress?: number; done?: boolean }) => void,
  ) {}

  private get program(): string { return join(this.programDir, PROGRAM) }
  private get folder(): string { return join(this.dir, FOLDER) }
  private installed = (): Promise<boolean> => stat(this.folder).then((s) => s.isDirectory(), () => false)
  private at = (name: string): string => join(this.dir, 'download', name)

  async status(): Promise<VoiceStatus> {
    const sizes = await Promise.all(FILES.flatMap((f) => [f.name, `${f.name}.part`]).map((n) => stat(this.at(n)).then((s) => s.size, () => 0)))
    return { ok: await isExecutable(this.program), installed: await this.installed(), sizeBytes: TOTAL_BYTES, partBytes: sizes.reduce((a, b) => a + b, 0), downloading: !!this.download }
  }

  // ───────── the download ─────────
  install(): Promise<void> {
    if (this.download) return this.download.running
    const abort = new AbortController()
    const running = this.fetchAll(abort.signal).finally(() => {
      this.download = undefined
      this.onProgress({ done: true })
    })
    this.download = { abort, running }
    this.onProgress({})
    return running
  }
  /** What has arrived so far stays, so the next try goes on from there. */
  async cancelInstall(): Promise<void> {
    this.download?.abort.abort()
    await this.download?.running.catch(() => undefined)
  }
  async remove(): Promise<void> {
    await this.cancelInstall()
    await this.queue
    this.close()
    await rm(this.dir, { recursive: true, force: true, maxRetries: 3 })
  }

  private async fetchAll(signal: AbortSignal): Promise<void> {
    if (await this.installed()) return
    let before = 0
    for (const f of FILES) {
      await fetchFile({
        url: f.url, dest: this.at(f.name), hash: { algorithm: 'sha256', hex: f.sha256 }, what: 'the voice', signal, fetch: this.fetch,
        onBytes: (done) => this.onProgress({ progress: Math.min(0.99, (before + done) / TOTAL_BYTES) }),
      })
      before += f.bytes
    }
    this.onProgress({}) // unpacking
    const work = this.at('unpacked')
    await rm(work, { recursive: true, force: true })
    await mkdir(join(work, 'raw'), { recursive: true })
    for (const f of FILES) {
      if (signal.aborted) throw new CancelledError()
      if (!f.unpack) {
        await move(this.at(f.name), join(work, f.name))
        continue
      }
      if (f.name.endsWith('.zip')) {
        const zip = await readFile(this.at(f.name))
        for (const [from, to] of Object.entries(f.unpack)) await writeFile(join(work, to), unzip(zip, from))
      } else {
        const res = await run('tar', ['-xzf', f.name, '-C', 'unpacked/raw'], { cwd: join(this.dir, 'download') }) // some tars take C: for the name of a server
         .catch((e: Error) => ({ code: -1, stderr: e.message }))
        if (res.code !== 0) throw new UserError("The voice couldn't be unpacked. Check that there is room on the disk and that the program tar is installed.", res.stderr)
        for (const [from, to] of Object.entries(f.unpack)) await move(join(work, 'raw', from), join(work, to))
      }
    }
    await rm(join(work, 'raw'), { recursive: true, force: true })
    await move(work, this.folder)
    await rm(join(this.dir, 'download'), { recursive: true, force: true })
  }

  // ───────── speaking ─────────
  close(): void {
    clearTimeout(this.idle)
    this.speaker?.stop()
    this.speaker = undefined
  }

  /** One request after another. The program goes away by itself when nobody types for a while. */
  private use<T>(job: (s: Speaker) => Promise<T>): Promise<T> {
    const mine = this.queue.then(async () => {
      if (!(await this.installed())) throw new UserError('Download the voice first.')
      if (!(await isExecutable(this.program))) throw new UserError('The program that runs the voice is missing from this build of Yokuyo.', this.program)
      clearTimeout(this.idle)
      try {
        const failed = (e: Error): never => {
          this.close()
          throw e instanceof UserError ? e : new UserError("The voice couldn't be started. Remove it in Settings and download it again.", e.message)
        }
        if (!this.speaker || this.speaker.closed) {
          // Windows refuses a damaged program at once, the others tell later
          try { this.speaker = new Speaker(this.program, this.folder) } catch (e) { failed(e as Error) }
        }
        const s = this.speaker!
        await s.ready.catch(failed)
        return await job(s)
      } finally {
        this.idle = setTimeout(() => this.close(), IDLE_MS)
        this.idle.unref()
      }
    })
    this.queue = mine.catch(() => undefined)
    return mine
  }

  private async phrases(s: Speaker, text: string, style: number): Promise<{ text: string; phrases: AccentPhrase[] }[]> {
    if (text.length > MAX_TEXT) throw new UserError(`That is too long for one go. Keep it under ${MAX_TEXT} characters.`)
    const out: { text: string; phrases: AccentPhrase[] }[] = []
    for (const line of sentences(text)) {
      const phrases = await s.ask('phrases', style, line).then((b) => JSON.parse(b.toString('utf8')) as AccentPhrase[], (e: Error) => {
        if (e instanceof UserError) throw e
        return [] // nothing in it that can be said
      })
      if (phrases.length) out.push({ text: line, phrases })
    }
    if (!out.length) throw new UserError('The voice finds nothing to say in this. Write a sentence in Japanese.')
    return out
  }

  read(text: string, style: number): Promise<VoiceSentence[]> {
    return this.use(async (s) => (await this.phrases(s, text, style)).map((l) => ({ text: l.text, phrases: l.phrases.map(phraseView) })))
  }

  /** A word of the dictionary, with the accent it has there whatever the voice would do. */
  sayWord(word: VoiceWord, style: number): ReturnType<Voice['say']> {
    return this.use(async (s) => {
      const read = (text: string) => s.ask('phrases', style, text).then((b) => JSON.parse(b.toString('utf8')) as AccentPhrase[], (e: Error) => { if (e instanceof UserError) throw e; return [] })
      const phrase = wordPhrase(word, await read(wordText(word)), await read(spelledWord(word)))
      if (!phrase) throw new UserError('The voice reads this word differently, so it can’t say it.')
      const phrases = JSON.parse((await s.ask('pitch', style, JSON.stringify(phrase))).toString('utf8')) as AccentPhrase[]
      const wav = await s.ask('speak', style, JSON.stringify(audioQuery(phrases)))
      return { ...joinSpeech([{ text: wordText(word), said: saidMorae(phrases), wav }]), accents: [phrases.map((p) => p.accent)] }
    }).catch((e: Error) => {
      throw e instanceof UserError ? e : new UserError("The voice couldn't say this word.", e.message)
    })
  }

  /** accents: where the pitch falls, for each phrase of each sentence; whatever doesn't fit is left to the voice. */
  say(text: string, style: number, accents?: number[][]): Promise<ReturnType<typeof joinSpeech> & { accents: number[][] }> {
    return this.use(async (s) => {
      const parts: Parameters<typeof joinSpeech>[0] = []
      const used: number[][] = []
      for (const [i, line] of (await this.phrases(s, text, style)).entries()) {
        const own = withAccents(line.phrases, accents?.[i])
        const changed = own?.some((p, k) => p.accent !== line.phrases[k].accent)
        const phrases = changed ? (JSON.parse((await s.ask('pitch', style, JSON.stringify(own))).toString('utf8')) as AccentPhrase[]) : line.phrases
        used.push(phrases.map((p) => p.accent))
        parts.push({ text: line.text, said: saidMorae(phrases), wav: await s.ask('speak', style, JSON.stringify(audioQuery(phrases))) })
      }
      return { ...joinSpeech(parts), accents: used }
    }).catch((e: Error) => {
      throw e instanceof UserError ? e : new UserError("The voice couldn't say this. Try other words.", e.message)
    })
  }
}
