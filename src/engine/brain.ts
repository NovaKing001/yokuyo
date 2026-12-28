import type { EngineWorker } from './client'

/** How long the worker stays after its last call, in ms. A bit of text on the side, such as counting today's review, keeps it for less. */
export const REST = 120_000
export const REST_SHORT = 15_000

/**
 * The long-lived worker with the dictionary and the pitch model. It is started by the first call that needs it, and
 * again after it died or was sent away. It keeps nothing that a new one couldn't work out again: everything a job
 * depends on, such as how strict the grading is, comes with the call.
 */
export class Brain {
  private worker: EngineWorker | undefined
  private ready: Promise<void> | undefined
  /** the pitch model takes a lot of memory, so it waits until something asks for it */
  private hearing: Promise<void> | undefined
  /** calls that have no answer yet, counted from before the worker is loaded */
  private running = 0
  private holds = 0
  private resting = false
  private lighter = false
  private until = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  constructor(private readonly make: () => EngineWorker, private readonly base: () => string) {}

  private async start(pitch: boolean): Promise<EngineWorker> {
    if (!this.worker || this.worker.failed) { this.worker = this.make(); this.ready = this.hearing = undefined }
    const w = this.worker
    // A load that fails is forgotten, unless a new worker has taken over.
    const forget = (e: unknown) => { if (this.worker === w) this.ready = this.hearing = undefined; throw e }
    this.ready ??= w.call('init', { base: this.base(), text: true, pitch: false }).catch(forget)
    if (pitch) this.hearing ??= w.call('init', { base: this.base(), text: false, pitch: true }).catch(forget)
    await Promise.all([this.ready, pitch ? this.hearing : undefined])
    return w
  }
  async use<T>(pitch: boolean, job: (w: EngineWorker) => Promise<T>, rest = REST): Promise<T> {
    if (pitch) this.lighter = false
    this.running++
    clearTimeout(this.timer)
    try { return await job(await this.start(pitch)) } finally { this.running--; this.stay(rest) }
  }
  private stay(ms: number) {
    this.until = Math.max(this.until, performance.now() + ms)
    this.settle()
  }
  private settle() {
    clearTimeout(this.timer)
    if (this.running || !this.worker || this.worker.failed) return
    // The memory only comes back with the whole worker, which finishes what it is doing first.
    if (this.lighter && this.hearing) return this.end()
    if (this.resting && !this.holds) this.timer = setTimeout(() => this.end(), Math.max(0, this.until - performance.now()))
  }
  private end() { this.lighter = false; this.worker?.close() }

  /** Whether the worker goes when nothing has needed it for a while. */
  rest(on: boolean) { this.resting = on; this.settle() }
  /** Keeps it until the returned function is called. */
  hold(): () => void {
    this.holds++
    this.settle()
    let held = true
    return () => { if (held) { held = false; this.holds--; this.stay(REST) } }
  }
  /** The pitch model goes as soon as nothing is running. */
  lighten() { if (this.hearing) { this.lighter = true; this.settle() } }
}
