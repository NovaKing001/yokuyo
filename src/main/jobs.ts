import { randomUUID } from 'node:crypto'
import type { DownloadRequest, Job, TranscribeWant } from '@shared/types'
import { UserError, errorDetail, isCancelled, plainMessage } from './errors'
import { readJson, writeJson } from './store'

export type JobSpec = { type: 'download'; request: DownloadRequest } | { type: 'import'; path: string } | { type: 'transcribe'; mediaId: string; want: TranscribeWant; trackId?: string; /** asked for along with the download */ early?: boolean } | { type: 'jellyfin'; mediaId: string }
export interface JobContext {
  signal: AbortSignal
  update(patch: Partial<Pick<Job, 'title' | 'stage' | 'progress' | 'speed' | 'eta'>>): void
}
export interface JobOutcome { mediaId: string; notes?: string[] }
interface Entry { job: Job; spec: JobSpec; abort?: AbortController; running?: Promise<void> }

/** Whisper keeps the whole computer busy, so it takes one recording at a time, and never the place of a download. */
const LANES = { fetch: 2, whisper: 1 }
const laneOf = (spec: JobSpec): keyof typeof LANES => (spec.type === 'transcribe' ? 'whisper' : 'fetch')
const about = (spec: JobSpec): Partial<Job> => (spec.type === 'transcribe' ? { mediaId: spec.mediaId, want: spec.want } : spec.type === 'jellyfin' ? { mediaId: spec.mediaId } : {})
const FINISHED = new Set(['done', 'error', 'cancelled'])

export class Jobs {
  private entries: Entry[] = []
  private closing = false
  constructor(
    private readonly file: string,
    private readonly work: (spec: JobSpec, ctx: JobContext) => Promise<JobOutcome>,
    private readonly changed: (jobs: Job[]) => void,
  ) {}

  /** Finished jobs are forgotten on restart; unfinished ones come back as errors that can be retried. */
  async load(): Promise<void> {
    const saved = await readJson<{ job: Job; spec: JobSpec }[]>(this.file)
    if (!Array.isArray(saved)) return
    for (const s of saved) {
      if (!s?.job?.id || !s.spec?.type || s.job.stage === 'done' || s.job.stage === 'cancelled') continue
      const job: Job = s.job.stage === 'error' ? s.job : { id: s.job.id, kind: s.job.kind, title: s.job.title, createdAt: s.job.createdAt, ...about(s.spec), stage: 'error', error: 'Interrupted when Yokuyo was closed. Retry to start it again.' }
      this.entries.push({ job, spec: s.spec })
    }
  }

  private save = (): Promise<void> => writeJson(this.file, this.entries.map(({ job, spec }) => ({ job, spec })))
  private emit(): void {
    this.changed(this.list())
  }
  /** Oldest first, copies. */
  list = (): Job[] => this.entries.map((e) => ({ ...e.job }))

  /** Whisper is writing subtitles for this item, or will be. */
  busyWith = (mediaId: string): boolean => this.entries.some((e) => e.spec.type === 'transcribe' && e.spec.want === 'subtitles' && e.spec.mediaId === mediaId && !FINISHED.has(e.job.stage))

  add(spec: JobSpec, title: string): Job {
    const same = this.entries.find((e) => !FINISHED.has(e.job.stage) && JSON.stringify(e.spec) === JSON.stringify(spec))
    if (same) return { ...same.job }
    const job: Job = { id: randomUUID(), kind: spec.type, title, stage: 'queued', createdAt: Date.now(), ...about(spec) }
    this.entries.push({ job, spec })
    this.touch()
    this.pump()
    return { ...job }
  }

  /** A job with nothing left to do, for files that are in the library already or can't be used. */
  addFinished(spec: JobSpec, title: string, result: { mediaId: string } | { error: string }): Job {
    const job: Job = { id: randomUUID(), kind: spec.type, title, createdAt: Date.now(), ...('mediaId' in result ? { stage: 'done', mediaId: result.mediaId } : { stage: 'error', error: result.error }) }
    this.entries.push({ job, spec })
    this.touch()
    return { ...job }
  }

  private touch(): void {
    void this.save().catch((e) => console.warn('Jobs could not be saved', e))
    this.emit()
  }

  private pump(): void {
    if (this.closing) return
    for (;;) {
      const free = (lane: keyof typeof LANES): boolean => this.entries.filter((e) => e.running && laneOf(e.spec) === lane).length < LANES[lane]
      const next = this.entries.find((e) => e.job.stage === 'queued' && !e.running && free(laneOf(e.spec)))
      if (!next) return
      next.running = this.runOne(next).finally(() => {
        next.running = undefined
        next.abort = undefined
        this.touch()
        this.pump()
      })
    }
  }

  private async runOne(e: Entry): Promise<void> {
    const abort = (e.abort = new AbortController())
    e.job.stage = e.spec.type === 'download' ? 'downloading' : e.spec.type === 'transcribe' ? 'listening' : 'preparing'
    this.touch()
    try {
      const { mediaId, notes } = await this.work(e.spec, {
        signal: abort.signal,
        update: (patch) => {
          if (abort.signal.aborted) return
          const staged = patch.stage && patch.stage !== e.job.stage
          Object.assign(e.job, patch)
          if (staged && !('progress' in patch)) e.job.progress = undefined
          this.emit()
        },
      })
      this.finish(e, { stage: 'done', mediaId, errorDetail: notes?.length ? notes.join('\n') : undefined })
    } catch (err) {
      if (this.closing) return // stays "unfinished" in the file, so the next start offers a retry
      if (isCancelled(err) || abort.signal.aborted) this.finish(e, { stage: 'cancelled' })
      else {
        if (!(err instanceof UserError)) console.error(`Job failed: ${e.job.title}`, err)
        this.finish(e, { stage: 'error', error: plainMessage(err), errorDetail: errorDetail(err) })
      }
    }
  }

  private finish(e: Entry, end: Partial<Job>): void {
    e.job = { id: e.job.id, kind: e.job.kind, title: e.job.title, createdAt: e.job.createdAt, ...about(e.spec), stage: 'done', ...end }
  }

  private find(id: string): Entry {
    const e = this.entries.find((x) => x.job.id === id)
    if (!e) throw new UserError('This job is no longer in the list.')
    return e
  }

  /** Resolves when the programs have stopped and their files are gone. */
  async cancel(id: string): Promise<void> {
    const e = this.find(id)
    if (e.running) {
      e.abort?.abort()
      await e.running
    } else if (e.job.stage === 'queued') {
      this.finish(e, { stage: 'cancelled' })
      this.touch()
    }
  }

  retry(id: string): Job {
    const e = this.find(id)
    if (e.running || !FINISHED.has(e.job.stage)) return { ...e.job }
    if (e.job.stage === 'done') return { ...e.job }
    this.finish(e, { stage: 'queued' })
    this.touch()
    this.pump()
    return { ...e.job }
  }

  async dismiss(id: string): Promise<void> {
    if (!this.entries.some((x) => x.job.id === id)) return
    await this.cancel(id)
    this.entries = this.entries.filter((x) => x.job.id !== id)
    this.touch()
  }

  /** On quit: stop everything, wait for the clean-up, keep the list. */
  async close(): Promise<void> {
    this.closing = true
    await this.save().catch(() => undefined)
    for (const e of this.entries) e.abort?.abort()
    await Promise.allSettled(this.entries.map((e) => e.running))
  }
}
