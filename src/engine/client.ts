import type { JobName, Jobs, Reply } from './protocol'

/** Promise wrapper around one engine worker. */
export class EngineWorker {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'yokuyo-engine' })
  private readonly waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>()
  private next = 1
  private dead: Error | null = null
  constructor() {
    this.worker.onmessage = (e: MessageEvent<Reply>) => {
      const r = e.data, w = this.waiting.get(r.id)
      this.waiting.delete(r.id)
      if (r.ok) w?.ok(r.result); else w?.no(new Error(r.message))
    }
    this.worker.onerror = (e) => { e.preventDefault(); this.fail(new Error(`The pitch engine stopped. ${e.message ?? ''}`.trim())) }
  }
  get busy() { return this.waiting.size > 0 }
  get failed() { return this.dead !== null }
  call<K extends JobName>(job: K, args: Jobs[K]['args'], transfer: Transferable[] = []): Promise<Jobs[K]['result']> {
    if (this.dead) return Promise.reject(this.dead)
    const id = this.next++
    return new Promise((ok, no) => { this.waiting.set(id, { ok: ok as (v: unknown) => void, no }); this.worker.postMessage({ id, job, args }, transfer) })
  }
  private fail(e: Error) { this.dead = e; this.worker.terminate(); for (const w of this.waiting.values()) w.no(e); this.waiting.clear() }
  close() { this.fail(new Error('The pitch engine was closed.')) }
}
