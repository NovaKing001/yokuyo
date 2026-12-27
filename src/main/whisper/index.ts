import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import type { Settings, WhisperModelId, WhisperStatus } from '@shared/types'
import { CancelledError, UserError, isCancelled } from '../errors'
import { tail } from '../media/ffmpeg'
import { parseWav } from '../media/wav'
import { isExecutable, run } from '../proc'
import { MODELS, modelUrl, type WhisperModel } from './models'
import { readTranscript, speechLine, type Speech, type Transcript } from './transcript'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
export interface WhisperProgress { model: WhisperModelId; progress?: number; done?: boolean }

const PROGRAM = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'
const VOICES = 'silero-vad.bin'

/** Whisper always listens to 30 seconds (1500 steps). A shorter window answers a short take much sooner; too short, and it repeats itself. */
const windowFor = (m: WhisperModel, seconds = 30): number => Math.min(1500, Math.max(m.id === 'small' ? 512 : 768, Math.ceil(seconds * 50) + 320))

/** whisper.cpp as a separate program: a crash or a cancel never touches the app. */
export class Whisper {
  private download?: { model: WhisperModelId; abort: AbortController; running: Promise<void> }
  private queue: Promise<unknown> = Promise.resolve()
  constructor(
    /** where the program and the voice detector are */
    private readonly programDir: string,
    private readonly modelDir: string,
    private readonly tempDir: string,
    private readonly settings: () => Settings,
    private readonly fetch: Fetch,
    private readonly onProgress: (p: WhisperProgress) => void,
  ) {}

  private path = (m: WhisperModel): string => join(this.modelDir, m.file)
  private known(id: string): WhisperModel {
    const m = MODELS.find((x) => x.id === id)
    if (!m) throw new UserError("Yokuyo doesn't know this model.")
    return m
  }
  private get program(): string {
    return this.settings().whisperPath ?? join(this.programDir, PROGRAM)
  }

  async status(): Promise<WhisperStatus> {
    const models = await Promise.all(MODELS.map(async (m) => {
      const [whole, part] = await Promise.all([m.file, `${m.file}.part`].map((f) => stat(join(this.modelDir, f)).then((s) => s.size, () => 0)))
      return { id: m.id, installed: whole > 0, sizeBytes: whole || m.approxBytes, partBytes: part }
    }))
    return { ok: await isExecutable(this.program), custom: !!this.settings().whisperPath, models, active: (await this.active())?.id, downloading: this.download?.model }
  }

  /** The chosen model, or whichever is there. */
  private async active(): Promise<WhisperModel | undefined> {
    const there = (await Promise.all(MODELS.map(async (m) => ((await stat(this.path(m)).catch(() => null)) ? m : undefined)))).filter((m) => !!m)
    return there.find((m) => m.id === this.settings().whisperModel) ?? there[0]
  }

  // ───────── models ─────────
  async install(id: WhisperModelId): Promise<void> {
    const model = this.known(id)
    if (this.download) {
      if (this.download.model === id) return this.download.running
      throw new UserError('Another model is still downloading. Wait for it, or cancel it first.')
    }
    const abort = new AbortController()
    const running = this.fetchModel(model, abort.signal).finally(() => {
      this.download = undefined
      this.onProgress({ model: id, done: true })
    })
    this.download = { model: id, abort, running }
    this.onProgress({ model: id })
    return running
  }
  /** What has arrived so far stays, so the next try goes on from there. */
  async cancelInstall(): Promise<void> {
    const d = this.download
    d?.abort.abort()
    await d?.running.catch(() => undefined)
  }
  async remove(id: WhisperModelId): Promise<void> {
    const m = this.known(id)
    if (this.download?.model === id) await this.cancelInstall()
    await Promise.all([rm(this.path(m), { force: true }), rm(`${this.path(m)}.part`, { force: true })])
  }

  private async fetchModel(m: WhisperModel, signal: AbortSignal): Promise<void> {
    if (await stat(this.path(m)).catch(() => null)) return
    await mkdir(this.modelDir, { recursive: true })
    const tmp = `${this.path(m)}.part`
    const hash = createHash('sha1')
    let have = await stat(tmp).then((s) => s.size, () => 0)
    let res: Response
    try {
      res = await this.fetch(modelUrl(m), { signal, headers: have ? { range: `bytes=${have}-` } : {} })
    } catch (e) {
      if (signal.aborted) throw new CancelledError()
      throw new UserError("Yokuyo couldn't reach huggingface.co to download the model. Check your internet connection and try again.", String(e))
    }
    // 416: everything was there already and only the last check is missing
    if (!res.ok && !(res.status === 416 && have)) throw new UserError(`huggingface.co didn't hand out the model (error ${res.status}). Try again later.`, modelUrl(m))
    if (res.status === 200) have = 0
    if (have) for await (const chunk of createReadStream(tmp)) hash.update(chunk as Buffer)
    const left = res.status === 416 ? 0 : Number(res.headers.get('content-length')) || 0
    const total = left ? have + left : 0
    const file = await open(tmp, have ? 'a' : 'w')
    try {
      let done = have
      let told = 0
      if (res.status !== 416) for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        if (signal.aborted) throw new CancelledError()
        await file.writeFile(chunk)
        hash.update(chunk)
        done += chunk.length
        if (Date.now() - told > 150) {
          told = Date.now()
          this.onProgress({ model: m.id, progress: Math.min(0.995, done / (total || m.approxBytes)) })
        }
      }
    } catch (e) {
      if (signal.aborted || isCancelled(e)) throw new CancelledError()
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw e
      throw new UserError('The download of the model was interrupted. Try again: it goes on where it stopped.', String(e))
    } finally {
      await file.close()
    }
    if (hash.digest('hex') !== m.sha1) {
      await rm(tmp, { force: true })
      throw new UserError("The downloaded model doesn't match its published checksum, so it was thrown away. Try again.")
    }
    await rename(tmp, this.path(m))
  }

  // ───────── listening ─────────
  private async ready(quick = false): Promise<{ program: string; model: WhisperModel }> {
    // A take should be checked within seconds, and there the small model is good enough.
    const small = quick && (await stat(this.path(MODELS[0])).catch(() => null)) ? MODELS[0] : undefined
    const model = small ?? (await this.active())
    if (!model) throw new UserError('Whisper needs a model first. Download one in Settings.')
    if (!(await isExecutable(this.program))) {
      throw new UserError(this.settings().whisperPath ? "The whisper-cli chosen in Settings can't be started. Pick another file or clear the setting." : 'whisper.cpp is missing from this build of Yokuyo. Choose a whisper-cli program in Settings.', this.program)
    }
    return { program: this.program, model }
  }

  /** The model that would be used now; its answers are kept apart from those of the others. */
  modelId = async (): Promise<WhisperModelId> => (await this.ready()).model.id

  /** A whole recording, for subtitles and word times. One at a time, and politely: practice goes first. */
  transcribe(wav: string, opts: { signal?: AbortSignal; onProgress?: (f: number) => void } = {}): Promise<Transcript> {
    const job = this.queue.then(() => this.listen(wav, { ...opts, words: true, nice: 10 }))
    this.queue = job.catch(() => undefined)
    return job
  }

  /** One take. Empty when there is no speech in it. */
  async hear(bytes: Uint8Array): Promise<string> {
    await mkdir(this.tempDir, { recursive: true })
    const wav = join(this.tempDir, `yokuyo-heard-${randomUUID().slice(0, 8)}.wav`)
    try {
      await writeFile(wav, bytes)
      const info = parseWav(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 4096)), bytes.length)
      const seconds = info ? info.dataBytes / (info.sampleRate * info.channels * (info.bits / 8)) : undefined
      const { words } = await this.listen(wav, { timeoutMs: 90_000, seconds })
      return words.map((w) => w.text).join('').trim()
    } finally {
      await rm(wav, { force: true })
    }
  }

  private async listen(wav: string, o: { signal?: AbortSignal; onProgress?: (f: number) => void; words?: boolean; nice?: number; timeoutMs?: number; /** for a short take: how long it is */ seconds?: number }): Promise<Transcript> {
    if (o.signal?.aborted) throw new CancelledError()
    const { program, model } = await this.ready(!o.words)
    await mkdir(this.tempDir, { recursive: true })
    const out = join(this.tempDir, `yokuyo-whisper-${randomUUID().slice(0, 8)}`)
    const cores = cpus().length || 4
    const speech: Speech[] = []
    try {
      const res = await run(program, [
        '-m', this.path(model), '-f', wav, '-l', 'ja', '-t', String(Math.min(cores, 8, Math.max(4, Math.floor(cores / 2)))),
        '--vad', '-vm', join(this.programDir, VOICES), '-vp', '100',
        // no context from line to line: one invented sentence would otherwise bring the next
        '-sns', '-mc', '0', '-ojf', '-of', out, '-pp',
        ...(o.words ? ['-dtw', model.dtw, '-nfa'] : ['-nf', '-ac', String(windowFor(model, o.seconds))]),
      ], {
        signal: o.signal, nice: o.nice, timeoutMs: o.timeoutMs,
        onStdoutLine: () => undefined,
        onStderrLine: (line) => {
          const s = speechLine(line)
          if (s) speech.push(s)
          const p = /progress\s*=\s*(\d+)%/.exec(line)
          if (p) o.onProgress?.(Math.min(1, Number(p[1]) / 100))
        },
      })
      const json = await readFile(`${out}.json`, 'utf8').then((t) => JSON.parse(t) as unknown, () => undefined)
      if (res.code !== 0 || !json) {
        if (res.timedOut) throw new UserError('Whisper took too long.')
        throw new UserError("Whisper couldn't listen to this recording. Your computer may be short of memory; a smaller model needs less.", tail(res.stderr))
      }
      return readTranscript(json, speech)
    } finally {
      await rm(`${out}.json`, { force: true })
    }
  }
}
