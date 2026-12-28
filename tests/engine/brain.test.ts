import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Brain, REST, REST_SHORT } from '../../src/engine/brain'
import type { EngineWorker } from '../../src/engine/client'
import { SR } from '../../src/engine/core/dsp'
import { AME, readBuf, trackOf, wav } from './helpers'
import { DEFAULT_SETTINGS } from '../../src/shared/defaults'
import type { JobName, Reply } from '../../src/engine/protocol'

class FakeWorker {
  log: string[] = []
  failed = false
  open = 0
  answers: (() => void)[] = []
  get busy() { return this.open > 0 }
  call(job: string, args: { text?: boolean; pitch?: boolean }): Promise<unknown> {
    if (this.failed) return Promise.reject(new Error('The pitch engine was closed.'))
    this.log.push(job === 'init' ? (args.pitch ? 'pitch' : 'text tools') : job)
    this.open++
    return new Promise((ok) => this.answers.push(() => { this.open--; ok(job) }))
  }
  close() { this.failed = true }
}
/** lets everything answer until nothing is waiting */
const settle = async () => { for (let i = 0; i < 10; i++) { for (const w of made) for (const a of w.answers.splice(0)) a(); await vi.advanceTimersByTimeAsync(0) } }
let made: FakeWorker[] = []
let brain: Brain
const ask = (pitch = false, rest?: number) => brain.use(pitch, (w) => w.call('text', { text: 'あ' }), rest)

describe('the long-lived worker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    made = []
    brain = new Brain(() => { const w = new FakeWorker(); made.push(w); return w as unknown as EngineWorker }, () => 'app://yokuyo/')
    brain.rest(true)
  })
  afterEach(() => void vi.useRealTimers())
  const once = async (pitch = false, rest?: number) => { const p = ask(pitch, rest); await settle(); return p }

  it('goes two minutes after its last call, and the next call starts it again with everything it needs', async () => {
    await once(true)
    await vi.advanceTimersByTimeAsync(REST - 1000)
    await once()
    await vi.advanceTimersByTimeAsync(REST - 1)
    expect(made[0].failed).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect(made[0].failed).toBe(true)
    await expect(once(true)).resolves.toBe('text')
    expect(made).toHaveLength(2)
    expect(made[1].log).toEqual(['text tools', 'pitch', 'text'])
  })
  it('does without the pitch model for text', async () => {
    await once()
    expect(made[0].log).toEqual(['text tools', 'text'])
  })
  it('goes sooner after something on the side, but not when something else was asked before', async () => {
    await once(false, REST_SHORT)
    await vi.advanceTimersByTimeAsync(REST_SHORT + 1)
    expect(made[0].failed).toBe(true)
    await once()
    await once(false, REST_SHORT)
    await vi.advanceTimersByTimeAsync(REST_SHORT + 1)
    expect(made[1].failed).toBe(false)
  })
  it('never goes while a call has no answer, or while it is still loading', async () => {
    await once()
    await vi.advanceTimersByTimeAsync(REST - 5)
    // loads the pitch model for a very long time, then works for a very long time
    const p = ask(true)
    await vi.advanceTimersByTimeAsync(REST * 3)
    expect(made[0].failed).toBe(false)
    made[0].answers.shift()!()
    await vi.advanceTimersByTimeAsync(REST * 3)
    expect(made[0].log.at(-1)).toBe('text')
    expect(made[0].failed).toBe(false)
    made[0].answers.shift()!()
    await expect(p).resolves.toBe('text')
    expect(made).toHaveLength(1)
  })
  it('stays between being ready and being asked', async () => {
    let went!: () => void
    const p = brain.use(true, async (w) => { await new Promise<void>((ok) => { went = ok }); return w.call('text', { text: 'あ' }) })
    await settle()
    brain.lighten()
    await vi.advanceTimersByTimeAsync(REST * 2)
    expect(made[0].failed).toBe(false)
    went()
    await settle()
    await expect(p).resolves.toBe('text')
    expect(made[0].failed).toBe(true)
  })
  it('stays while a page holds it, and two minutes longer', async () => {
    const a = brain.hold(), b = brain.hold()
    await once(true)
    await vi.advanceTimersByTimeAsync(REST * 5)
    a(); a()
    await vi.advanceTimersByTimeAsync(REST * 5)
    expect(made[0].failed).toBe(false)
    b()
    await vi.advanceTimersByTimeAsync(REST - 1)
    expect(made[0].failed).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect(made[0].failed).toBe(true)
  })
  it('stays for good when the setting is off, and goes when it is switched on again', async () => {
    brain.rest(false)
    await once()
    await vi.advanceTimersByTimeAsync(REST * 50)
    expect(made[0].failed).toBe(false)
    brain.rest(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(made[0].failed).toBe(true)
  })
  it('gives the pitch model back when asked to, also while a page holds it, but not without need', async () => {
    brain.hold()
    await once()
    brain.lighten()
    expect(made[0].failed).toBe(false)
    await once(true)
    brain.lighten()
    expect(made[0].failed).toBe(true)
    brain.lighten()
    await once()
    await once(true)
    expect(made).toHaveLength(2)
    expect(made[1].failed).toBe(false)
  })
  it('answers calls that come at the very moment it goes', async () => {
    await once()
    await vi.advanceTimersByTimeAsync(REST)
    const all = Promise.all([ask(), ask(true), ask()])
    await settle()
    await expect(all).resolves.toEqual(['text', 'text', 'text'])
  })
})

/** The real worker, loaded from scratch. */
async function realWorker() {
  vi.resetModules()
  const scope: { location: { href: string }; onmessage?: (e: unknown) => Promise<void>; postMessage(r: Reply): void } = { location: { href: 'http://x/' }, postMessage: (r) => { last = r } }
  let last: Reply
  vi.stubGlobal('self', scope)
  vi.stubGlobal('fetch', async (u: URL) => { const wasm = u.pathname.endsWith('.wasm'); return new Response(readBuf(wasm ? 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm' : `public${u.pathname}`)) })
  await import('../../src/engine/worker')
  const call = async (job: JobName, args: unknown) => { await scope.onmessage!({ data: { id: 1, job, args } }); if (!last.ok) throw new Error(last.message); return last.result as never }
  await call('init', { base: 'http://x/', text: true, pitch: false })
  return call
}
describe('a worker that was started again', () => {
  afterEach(() => void vi.unstubAllGlobals())
  it('says the same as the one that went, whatever that one did before', async () => {
    const ref = wav('tests/fixtures/ame_ref.wav').samples, x = wav('tests/fixtures/ame_flat.wav').samples, track = await trackOf(ref)
    const take = { samples: x, sampleRate: SR, durationSec: x.length / SR, peak: 0.5 }
    const jobs = async (call: Awaited<ReturnType<typeof realWorker>>) => {
      const line = await call('text', { text: AME })
      const score = (strictness: number, songMode = false) => call('score', { reference: track, start: 0, end: ref.length / SR, referenceSamples: ref, take, line, settings: { ...DEFAULT_SETTINGS, strictness, songMode } })
      const kana = ['あ', 'め', 'が']
      return structuredClone([line, await score(0.2), await score(1), await score(0.5, true), await call('search', { text: 'はし', limit: 12 }), await call('search', { text: '食べました' }), await call('entry', { surface: '傘' }), await call('scan', { text: AME, at: 0 }),
        await call('samples', { samples: x, sampleRate: SR }), await call('melody', { take, kana }), await call('pair', { take, short: ['お', 'ば'], long: ['お', 'ば', 'あ'], kind: 'long' }), await call('align', { line, track, start: 0, end: ref.length / SR, samples: ref })])
    }
    const old = await realWorker()
    const first = await jobs(old)
    expect(await jobs(old)).toEqual(first)
    expect(await jobs(await realWorker())).toEqual(first)
    expect(first[1]).not.toEqual(first[2])
  }, 60_000)
})
