import type { LivePitchFrame, MicSession, Recording } from '@shared/types'
import { median, Resampler, SR } from '../core/dsp'
import { LIVE_HOP, LIVE_WINDOW, LiveTracker } from '../core/live'

export class MicError extends Error {
  constructor(readonly code: 'denied' | 'none' | 'busy' | 'other', message: string) { super(message); this.name = 'MicError' }
}
function explain(e: unknown): MicError {
  const name = (e as DOMException)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return new MicError('denied', 'Yokuyo is not allowed to use the microphone. Turn on microphone access for it in your system privacy settings, then try again.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new MicError('none', 'No microphone was found. Plug one in or turn it on, then try again.')
  if (name === 'NotReadableError' || name === 'AbortError') return new MicError('busy', 'The microphone could not be started. Another app may be using it.')
  return new MicError('other', `The microphone could not be started. ${(e as Error)?.message ?? ''}`.trim())
}

/** Echo cancellation, noise suppression and automatic gain reshape pitch and timing, so all stay off. */
const constraints = (deviceId?: string): MediaStreamConstraints => ({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } })

async function openStream(deviceId?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError('other', 'This window has no access to microphones.')
  try { return await navigator.mediaDevices.getUserMedia(constraints(deviceId)) } catch (e) {
    const name = (e as DOMException)?.name
    // The saved microphone may be unplugged: use the system default instead.
    if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) try { return await navigator.mediaDevices.getUserMedia(constraints()) } catch (e2) { throw explain(e2) }
    throw explain(e)
  }
}

export async function listMics(): Promise<{ deviceId: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
  let list = await inputs()
  if (list.length && list.every((d) => !d.label)) {
    // Names stay hidden until the microphone has been opened once.
    const s = await openStream()
    list = await inputs()
    s.getTracks().forEach((t) => t.stop())
  }
  return list.filter((d) => d.deviceId !== 'communications').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
}

/**
 * How much of the sound just before a recording belongs to it, in samples from the end of `x`. People often start
 * a moment early; without this the first kana would be cut off. `beeps`: frequencies of the app's own signals, which are not speech.
 */
export function leadIn(x: Float32Array, rate: number, beeps: number[] = []): number {
  const hop = Math.round(rate * 0.01), n = Math.floor(x.length / hop)
  const talks = (k: number) => {
    const at = x.length - (k + 1) * hop
    let e = 0
    for (let i = at; i < at + hop; i++) e += x[i] ** 2
    if (10 * Math.log10(e / hop + 1e-12) < -50) return false
    // A pure tone puts (nearly) all of its power on one frequency. Longer than a hop, to tell it from a voice.
    const from = Math.max(0, at - hop), len = at + hop - from
    let all = 0
    for (let i = from; i < from + len; i++) all += x[i] ** 2
    return !beeps.some((f) => {
      let re = 0, im = 0
      for (let i = 0; i < len; i++) { const p = (2 * Math.PI * f * i) / rate; re += x[from + i] * Math.cos(p); im += x[from + i] * Math.sin(p) }
      return (2 * (re * re + im * im)) / len > all * 0.7
    })
  }
  if (!talks(0) && !talks(1)) return 0
  let last = 0
  for (let k = 0; k < n && k - last <= 11; k++) if (talks(k)) last = k
  return Math.min(x.length, (last + 3) * hop)
}

interface Capture { ctx: AudioContext; label: string; onBlock: Set<(frame: number, x: Float32Array) => void>; ended(): boolean; close(): Promise<void> }
async function openCapture(workletUrl: string, deviceId?: string): Promise<Capture> {
  const stream = await openStream(deviceId)
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  try {
    await ctx.audioWorklet.addModule(workletUrl)
    if (ctx.state !== 'running') await ctx.resume()
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop())
    await ctx.close()
    throw explain(e)
  }
  const source = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'yokuyo-capture', { numberOfInputs: 1, numberOfOutputs: 0 })
  const onBlock: Capture['onBlock'] = new Set()
  node.port.onmessage = (e: MessageEvent<{ frame: number; samples: Float32Array }>) => { for (const f of onBlock) f(e.data.frame, e.data.samples) }
  source.connect(node)
  // An unplugged microphone goes on as pure silence. No sound at all is easier to notice.
  let ended = false
  stream.getAudioTracks()[0]?.addEventListener('ended', () => { ended = true; node.port.onmessage = null })
  let closed: Promise<void> | undefined
  return {
    ctx, onBlock, ended: () => ended, label: stream.getAudioTracks()[0]?.label || 'Microphone',
    close: () => (closed ??= (async () => {
      node.port.postMessage('stop'); node.port.onmessage = null; onBlock.clear()
      source.disconnect(); stream.getTracks().forEach((t) => t.stop())
      if (ctx.state !== 'closed') await ctx.close()
    })()),
  }
}

export async function openMic(workletUrl: string, deviceId?: string): Promise<MicSession> {
  const cap = await openCapture(workletUrl, deviceId)
  const rate = cap.ctx.sampleRate, listeners = new Set<(f: LivePitchFrame) => void>()
  let blocks: Float32Array[] | null = null, origin = -1, first: (() => void) | null = null, afterBlock: (() => void) | null = null, closed = false
  let down = new Resampler(rate, SR), tracker = new LiveTracker()
  /** what latest() can look back at */
  const LATEST = 3840
  const ring = new Float32Array(LATEST + SR)
  let have = 0, clock0 = -1, produced = 0, expected = -1

  /** Seconds of the newest sound that are always at hand, whether or not it is being recorded */
  const LEAD = 0.8
  let recent: Float32Array[] = [], recentLen = 0, recentEnd = 0

  // Audio clock against the page's clock: messages can only arrive late, so the earliest one is right.
  let ahead = Infinity
  cap.onBlock.add((frame, x) => {
    ahead = Math.min(ahead + 1e-6, performance.now() / 1000 - (frame + x.length) / rate)
    if (blocks) { if (origin < 0) origin = frame; first?.(); first = null; blocks.push(x) }
    if (recentEnd !== frame) { recent = []; recentLen = 0 }
    recent.push(x); recentLen += x.length; recentEnd = frame + x.length
    while (recentLen - recent[0].length > rate * LEAD) recentLen -= recent.shift()!.length
    // A gap in the audio clock (sleep, device hiccup) restarts the live tracker.
    if (clock0 < 0 || frame !== expected) { ahead = performance.now() / 1000 - (frame + x.length) / rate; down = new Resampler(rate, SR); tracker = new LiveTracker(); have = 0; produced = 0; clock0 = frame }
    expected = frame + x.length
    const y = down.push(x)
    for (let i = 0; i < y.length;) {
      const take = Math.min(y.length - i, LIVE_HOP - (produced % LIVE_HOP))
      if (have + take > ring.length) { const keep = Math.min(have, LATEST); ring.copyWithin(0, have - keep, have); have = keep }
      ring.set(y.subarray(i, i + take), have); have += take; produced += take; i += take
      if (produced % LIVE_HOP || have < LIVE_WINDOW || !listeners.size) continue
      const f = tracker.frame(ring.subarray(have - LIVE_WINDOW, have))
      const at = clock0 / rate + (produced - LIVE_WINDOW / 2) / SR, t = blocks && origin >= 0 ? at - origin / rate : -1
      for (const l of listeners) l({ t: t < 0 ? -1 : t, at: at + ahead, ...f })
    }
    afterBlock?.(); afterBlock = null
  })

  return {
    label: cap.label,
    ended: () => closed || cap.ended(),
    async startRecording(o) {
      if (closed) throw new MicError('other', 'The microphone is closed.')
      if (cap.ctx.state !== 'running') await cap.ctx.resume()
      blocks = []; origin = -1
      let lead = 0
      if (o?.early && recentLen) {
        const x = new Float32Array(recentLen)
        let at = 0
        for (const b of recent) { x.set(b, at); at += b.length }
        lead = leadIn(x, rate, o.beeps)
        if (lead) { blocks.push(x.slice(x.length - lead)); origin = recentEnd - lead }
      }
      await new Promise<void>((ok, no) => {
        const timer = setTimeout(() => { first = null; blocks = null; no(new MicError('busy', 'The microphone is not sending any sound. Check that it is connected, then try again.')) }, 3000)
        first = () => { clearTimeout(timer); ok() }
      })
      return lead / rate
    },
    async stopRecording(): Promise<Recording> {
      // Wait for the block that holds the moment of the click.
      if (blocks && !closed) await new Promise<void>((ok) => { const timer = setTimeout(ok, 120); afterBlock = () => { clearTimeout(timer); ok() } })
      const got = blocks ?? []
      blocks = null
      const samples = new Float32Array(got.reduce((n, b) => n + b.length, 0))
      let at = 0, peak = 0
      for (const b of got) { samples.set(b, at); at += b.length }
      for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a }
      return { samples, sampleRate: rate, durationSec: samples.length / rate, peak }
    },
    recordingTime: () => (blocks && origin >= 0 ? performance.now() / 1000 - ahead - origin / rate : -1),
    latest: () => ring.slice(Math.max(0, have - LATEST), have),
    onFrame(cb) { listeners.add(cb); return () => { listeners.delete(cb) } },
    async close() { closed = true; listeners.clear(); await cap.close() },
  }
}

/** Short rising chirp: easy to find by correlation and not unpleasant. */
export function clickSignal(rate: number): Float32Array {
  const n = Math.round(rate * 0.012), x = new Float32Array(n)
  for (let i = 0; i < n; i++) { const t = i / rate, u = i / n; x[i] = 0.8 * Math.sin(2 * Math.PI * (1200 * t + 0.5 * (3800 / 0.012) * t * t)) * Math.sin(Math.PI * u) ** 2 }
  return x
}
/** Delay in samples of each click, or null where it isn't clearly heard. `clicks` are expected positions in x. */
export function findClicks(x: Float32Array, click: Float32Array, clicks: number[], maxDelay: number): (number | null)[] {
  let ce = 0
  for (const v of click) ce += v * v
  return clicks.map((c) => {
    const from = Math.max(0, Math.round(c)), to = Math.min(x.length - click.length, from + maxDelay)
    if (to <= from) return null
    let e = 0, best = 0, at = -1
    for (let i = 0; i < click.length; i++) e += x[from + i] ** 2
    const scores = new Float32Array(to - from)
    for (let s = from; s < to; s++) {
      let r = 0
      for (let i = 0; i < click.length; i++) r += x[s + i] * click[i]
      const level = Math.sqrt(Math.max(e, 1e-9) * ce)
      scores[s - from] = Math.abs(r) / Math.max(level, 1e-4 * ce)
      if (scores[s - from] > best) { best = scores[s - from]; at = s }
      e += x[s + click.length] ** 2 - x[s] ** 2
    }
    if (best < 0.45) return null
    // The direct sound comes before its echoes: take the first peak nearly as strong.
    for (let s = 1; s < scores.length - 1; s++) if (scores[s] > best * 0.85 && scores[s] >= scores[s - 1] && scores[s] >= scores[s + 1]) return s + from - c
    return at - c
  })
}
/** Median delay in ms, or null unless most clicks agree. */
export function agreeOnLatency(delays: (number | null)[], rate: number): number | null {
  const ms = delays.filter((d): d is number => d !== null).map((d) => (d / rate) * 1000)
  if (ms.length < 3) return null
  const mid = median(ms), close = ms.filter((v) => Math.abs(v - mid) < 12)
  return close.length >= Math.max(3, Math.ceil(delays.length / 2)) && mid >= 0 ? Math.round(median(close)) : null
}

export async function calibrateLatency(workletUrl: string, deviceId?: string): Promise<number | null> {
  const cap = await openCapture(workletUrl, deviceId)
  try {
    const { ctx } = cap, rate = ctx.sampleRate, click = clickSignal(rate), count = 6
    const buffer = ctx.createBuffer(1, click.length, rate)
    buffer.copyToChannel(click as Float32Array<ArrayBuffer>, 0)
    const got: { frame: number; x: Float32Array }[] = []
    cap.onBlock.add((frame, x) => { got.push({ frame, x }) })
    const start = ctx.currentTime + 0.4
    // Uneven spacing, so that an echo of one click can't pass for the next
    const times = Array.from({ length: count }, (_, i) => start + i * 0.55 + (i % 2) * 0.07)
    for (const t of times) { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(ctx.destination); s.start(t) }
    const until = times[count - 1] + 0.65
    await new Promise<void>((ok) => { const poll = setInterval(() => { if (ctx.currentTime >= until || ctx.state === 'closed') { clearInterval(poll); ok() } }, 50); setTimeout(() => { clearInterval(poll); ok() }, 9000) })
    if (!got.length) return null
    const from = got[0].frame, last = got[got.length - 1], x = new Float32Array(last.frame + last.x.length - from)
    for (const g of got) x.set(g.x, g.frame - from)
    return agreeOnLatency(findClicks(x, click, times.map((t) => t * rate - from), Math.round(rate * 0.5)), rate)
  } finally { await cap.close() }
}
