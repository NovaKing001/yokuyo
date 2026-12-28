import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import type { Settings, WhisperGpu, WhisperModelId, WhisperStatus } from '@shared/types'
import { fetchFile, type Fetch } from '../download'
import { CancelledError, UserError } from '../errors'
import { tail } from '../media/ffmpeg'
import { parseWav } from '../media/wav'
import { isExecutable, run, type RunResult } from '../proc'
import { findGpu, type Gpu } from './gpu'
import { MODELS, modelUrl, type WhisperModel } from './models'
import { readTranscript, speechLine, type Speech, type Transcript } from './transcript'

export interface WhisperProgress { model: WhisperModelId; progress?: number; done?: boolean }

const PROGRAM = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'
const VOICES = 'silero-vad.bin'

/** Whisper always listens to 30 seconds (1500 steps). A shorter window answers a short take much sooner; too short, and it repeats itself. */
const windowFor = (m: WhisperModel, seconds = 30): number => Math.min(1500, Math.max(m.id === 'small' ? 512 : 768, Math.ceil(seconds * 50) + 320))

/** whisper.cpp as a separate program: a crash or a cancel never touches the app. */
export class Whisper {
  private download?: { model: WhisperModelId; abort: AbortController; running: Promise<void> }
  private waiting = new Set<(f: number) => void>()
  private queue: Promise<unknown> = Promise.resolve()
  private looked?: { program: string; gpu: Promise<Gpu | undefined> }
  /** the program whose work on the graphics card went wrong; from then on it uses the processor */
  private gpuFailed?: string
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
    const ok = await isExecutable(this.program)
    return { ok, custom: !!this.settings().whisperPath, gpu: ok ? await this.gpuStatus() : undefined, models, active: (await this.active())?.id, downloading: this.download?.model }
  }

  // ───────── the graphics card ─────────
  /** Looked for once for each program. */
  private gpu(): Promise<Gpu | undefined> {
    const { program } = this
    if (this.looked?.program !== program) this.looked = { program, gpu: this.look(program) }
    return this.looked.gpu
  }
  private async look(program: string): Promise<Gpu | undefined> {
    const empty = join(this.tempDir, `yokuyo-look-${randomUUID().slice(0, 8)}`)
    try {
      await mkdir(this.tempDir, { recursive: true })
      await writeFile(empty, '')
      return await findGpu(program, empty)
    } catch {
      return undefined
    } finally {
      await rm(empty, { force: true })
    }
  }
  private async gpuStatus(): Promise<WhisperGpu> {
    const name = (await this.gpu())?.name
    if (!name) return { state: 'none' }
    return { state: !this.settings().whisperGpu ? 'off' : this.gpuFailed === this.program ? 'failed' : 'on', name }
  }
  /** Gives the graphics card another chance, after the switch in Settings was used. */
  retryGpu(): void {
    this.gpuFailed = undefined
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
  /** Fetches the chosen model when there is none yet, or waits for the one that is on its way. */
  async setUp(signal: AbortSignal, onProgress: (f: number) => void): Promise<void> {
    if (await this.active()) return
    if (signal.aborted) throw new CancelledError()
    const mine = !this.download
    this.waiting.add(onProgress)
    let stop = (): void => undefined
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = () => {
        // A download that was started in Settings goes on.
        if (mine) void this.cancelInstall()
        reject(new CancelledError())
      }
      signal.addEventListener('abort', stop, { once: true })
    })
    try {
      await Promise.race([this.download?.running ?? this.install(this.settings().whisperModel), stopped])
    } finally {
      signal.removeEventListener('abort', stop)
      this.waiting.delete(onProgress)
    }
  }
  async remove(id: WhisperModelId): Promise<void> {
    const m = this.known(id)
    if (this.download?.model === id) await this.cancelInstall()
    await Promise.all([rm(this.path(m), { force: true }), rm(`${this.path(m)}.part`, { force: true })])
  }

  private fetchModel(m: WhisperModel, signal: AbortSignal): Promise<void> {
    return fetchFile({
      url: modelUrl(m), dest: this.path(m), hash: { algorithm: 'sha1', hex: m.sha1 }, what: 'the model', signal, fetch: this.fetch,
      onBytes: (done, total) => {
        const progress = Math.min(0.995, done / (total || m.approxBytes))
        this.onProgress({ model: m.id, progress })
        for (const tell of this.waiting) tell(progress)
      },
    })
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
    let mine = false
    const job = this.queue.then(() => { mine = true; return this.listen(wav, { ...opts, words: true, nice: 10 }) })
    this.queue = job.catch(() => undefined)
    const { signal } = opts
    if (!signal) return job
    // Whoever is still waiting for their turn can leave at once.
    return new Promise((resolve, reject) => {
      const stop = (): void => { if (!mine) reject(new CancelledError()) }
      if (signal.aborted) stop()
      signal.addEventListener('abort', stop, { once: true })
      job.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
    })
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
    let speech: Speech[] = []
    const attempt = (gpu: Gpu | undefined): Promise<RunResult> => {
      speech = []
      return run(program, [
        '-m', this.path(model), '-f', wav, '-l', 'ja', '-t', String(Math.min(cores, 8, Math.max(4, Math.floor(cores / 2)))),
        '--vad', '-vm', join(this.programDir, VOICES), '-vp', '100',
        // no context from line to line: one invented sentence would otherwise bring the next
        '-sns', '-mc', '0', '-ojf', '-of', out, '-pp',
        ...(o.words ? ['-dtw', model.dtw, '-nfa'] : ['-nf', '-ac', String(windowFor(model, o.seconds))]),
        ...(!gpu ? ['-ng'] : gpu.device ? ['-dev', String(gpu.device)] : []),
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
    }
    try {
      const gpu = this.settings().whisperGpu && this.gpuFailed !== program ? await this.gpu() : undefined
      let res = await attempt(gpu)
      if (gpu && res.code !== 0 && !res.timedOut) {
        // Its memory may be full, or its driver may not be up to this. The processor always is.
        await rm(`${out}.json`, { force: true })
        res = await attempt(undefined)
        if (res.code === 0) this.gpuFailed = program
      }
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
