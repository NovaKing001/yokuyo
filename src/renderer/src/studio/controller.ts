import { createStore } from 'zustand/vanilla'
import type { Cue, CurvePoint, LineText, LivePitchFrame, MediaItem, MicSession, MoraTiming, PitchTrack, Recording, SubtitleTrack, TakeMeta, TakeResult } from '@shared/types'
import { engine } from '@/lib/engine'
import { clamp, findTakeOffset, lerp, longestGap, median, moraHeights, stRange } from '@/lib/geometry'
import { ankiFurigana, writtenMorae } from '@/lib/kana'
import { gradeFor, message } from '@/lib/format'
import { MIC_HELP, micProblem, openMic } from '@/lib/mic'
import type { MicProblem } from '@/lib/mic'
import { useApp } from '@/store/app'

export type Phase =
  | 'idle' | 'listen' | 'ready' | 'recording' | 'scoring' | 'result'
  | 'countin' | 'karaoke' | 'finishing' | 'summary'

/** Everything the stage needs to draw one line. Times are media seconds. */
export interface LineData {
  cue: Cue
  text: LineText | null
  /** the kana as written, one per mora */
  kana: string[]
  timings: MoraTiming[]
  points: CurvePoint[]
  heights: number[]
  centreHz: number
  voiced: boolean
  range: { lo: number; hi: number }
  /** false while the analysis has not reached this line yet */
  settled: boolean
}
export interface TakeView {
  cue: Cue
  line: LineData
  result: TakeResult
  recording: Recording
  /** seconds into the recording where the line starts */
  offset: number
  rate: number
  mode: 'shadow' | 'karaoke'
  createdAt: number
}
export interface StudioState {
  item: MediaItem | null
  loadError: string | null
  mediaError: string | null
  cues: Cue[]
  cuesState: 'loading' | 'ready' | 'error' | 'none'
  translations: Cue[]
  index: number
  line: LineData | null
  /** bumps whenever something the canvas draws has changed */
  version: number
  phase: Phase
  playing: boolean
  loop: boolean
  analysis: { status: 'loading' | 'running' | 'done' | 'error'; fraction: number; error?: string }
  mic: { status: 'closed' | 'opening' | 'open' | 'problem'; problem?: MicProblem; label?: string; session: MicSession | null }
  take: TakeView | null
  timing: 'aligned' | 'raw'
  mora: number | null
  hearing: 'original' | 'yours' | null
  countIn: number
  karaoke: Map<string, TakeView>
  karaokeFrom: number
  best: Map<string, number>
  advancing: boolean
  finding: boolean
}

const PAD = 0.06
const VOICE_KEY = 'yokuyo.voiceHz'
const FLOW: Phase[] = ['listen', 'ready', 'recording', 'scoring', 'countin', 'karaoke', 'finishing']
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const settings = () => useApp.getState().settings
const app = () => useApp.getState()

export function pickTrack(item: MediaItem): SubtitleTrack | undefined {
  return item.subtitles.find((s) => s.id === item.activeSubtitleId) ?? item.subtitles.find((s) => s.lang.startsWith('ja')) ?? item.subtitles[0]
}

/** Last cue that has started by t; -1 before the first. */
export function cueAt(cues: Cue[], t: number): number {
  let lo = 0
  let hi = cues.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export class StudioController {
  readonly media = document.createElement('video')
  readonly store = createStore<StudioState>(() => ({
    item: null, loadError: null, mediaError: null, cues: [], cuesState: 'loading', translations: [], index: 0, line: null, version: 0,
    phase: 'idle', playing: false, loop: false, analysis: { status: 'loading', fraction: 0 },
    mic: { status: 'closed', session: null }, take: null, timing: 'aligned', mora: null, hearing: null, countIn: 0,
    karaoke: new Map(), karaokeFrom: 0, best: new Map(), advancing: false, finding: false,
  }))

  /** the voice being recorded right now, on the media clock */
  live: { t: number; hz: number }[] = []
  /** when a verdict reveal started, for the lighting-up sequence */
  revealAt = 0
  track: PitchTrack | null = null

  private disposed = false
  private run = 0
  private abort = new AbortController()
  private lines = new Map<string, LineData>()
  private pending = new Map<string, Promise<LineData | null>>()
  private texts = new Map<string, Promise<LineText | null>>()
  private cleanup: (() => void)[] = []
  private micIdle: Promise<unknown> = Promise.resolve()
  private recordingOn = new Set<MicSession>()
  private second: MicSession | null = null
  private ctx: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private takeClock: { startedAt: number; from: number; view: TakeView } | null = null
  private shadow: { onsetTake: number | null; onsetRef: number; lastT: number; lastAt: number; start: number; rate: number } | null = null
  private cueToken = 0
  private noiseDb = -60
  private voiceHz = Number(localStorage.getItem(VOICE_KEY)) || 0
  private heard: number[] = []
  private savedPos = -1
  private cueKey = ''

  constructor(readonly mediaId: string, private readonly startAt?: number) {
    this.media.preload = 'auto'
    this.media.playsInline = true
    this.media.preservesPitch = true
    this.media.className = 'media-el'
  }

  get s() { return this.store.getState() }
  private set(p: Partial<StudioState>) { if (!this.disposed) this.store.setState(p) }
  private redraw() { this.set({ version: this.s.version + 1 }) }

  // ───────── opening and closing ─────────
  async open() {
    this.listen()
    try {
      const item = await window.yokuyo.library.get(this.mediaId)
      if (this.disposed) return
      if (!item) return this.set({ loadError: 'This item is no longer in your library.' })
      this.set({ item })
      this.media.src = item.mediaUrl
      const at = this.startAt ?? item.lastPositionSec ?? 0
      this.media.currentTime = at
      this.cleanup.push(useApp.subscribe((now, before) => {
        const next = now.items.find((i) => i.id === this.mediaId)
        if (next && next !== before.items.find((i) => i.id === this.mediaId)) this.useItem(next)
        if (now.settings.playbackRate !== before.settings.playbackRate) this.media.playbackRate = now.settings.playbackRate
        if (now.settings.micDeviceId !== before.settings.micDeviceId) void this.reopenMic()
        if (now.settings !== before.settings) this.redraw()
      }))
      window.yokuyo.library.update(this.mediaId, { lastOpenedAt: Date.now() }).then((i) => this.useItem(i), () => {})
      void this.loadCues(at)
      void this.analyse(at)
      void this.loadBest()
      if (settings().onboarded) void this.openMic()
    } catch (e) { this.set({ loadError: message(e) }) }
  }

  dispose() {
    this.savePosition()
    this.cancel()
    this.disposed = true
    this.abort.abort()
    this.cleanup.forEach((f) => f())
    this.media.pause()
    this.media.removeAttribute('src')
    this.media.load()
    this.media.remove()
    const { session } = this.s.mic
    void this.micIdle.finally(() => { void session?.close(); void this.second?.close() })
    void this.ctx?.close()
  }

  private listen() {
    const on = (type: string, f: () => void) => {
      this.media.addEventListener(type, f)
      this.cleanup.push(() => this.media.removeEventListener(type, f))
    }
    on('play', () => this.set({ playing: true }))
    on('pause', () => { this.set({ playing: false }); this.savePosition() })
    on('ended', () => this.set({ playing: false }))
    on('seeked', () => this.redraw())
    on('loadedmetadata', () => { 
      this.media.playbackRate = settings().playbackRate
      const at = this.startAt ?? this.s.item?.lastPositionSec ?? 0
      if (at && !this.media.currentTime) this.media.currentTime = at
      this.set({ mediaError: null })
    })
    on('error', () => {
      if (!this.media.getAttribute('src')) return
      this.set({ mediaError: this.media.error?.code === 4 ? 'This file could not be played. It may have been moved, or it uses a format Yokuyo can’t read.' : 'Playback stopped because the file could not be read.' })
    })
    const timer = setInterval(() => this.follow(), 40)
    this.cleanup.push(() => clearInterval(timer))
    const saver = setInterval(() => this.savePosition(), 10_000)
    this.cleanup.push(() => clearInterval(saver))
    this.cleanup.push(window.yokuyo.takes.onChange(() => void this.loadBest()))
  }

  private useItem(item: MediaItem) {
    const old = this.s.item
    this.set({ item })
    const key = (i: MediaItem | null) => {
      const t = i && pickTrack(i)
      return `${t?.id}/${t?.offsetMs}/${i?.translationSubtitleId}/${i?.subtitles.find((s) => s.id === i.translationSubtitleId)?.offsetMs}`
    }
    if (key(old) !== key(item) || key(item) !== this.cueKey) void this.loadCues(this.media.currentTime)
  }

  private savePosition() {
    const t = this.media.currentTime
    if (!this.s.item || !Number.isFinite(t) || Math.abs(t - this.savedPos) < 0.5) return
    this.savedPos = t
    window.yokuyo.library.update(this.mediaId, { lastPositionSec: t }).catch(() => {})
  }

  private async loadBest() {
    try {
      const takes = await window.yokuyo.takes.list({ mediaId: this.mediaId })
      const best = new Map<string, number>()
      for (const t of takes) best.set(t.cueId, Math.max(best.get(t.cueId) ?? 0, t.total))
      this.set({ best })
    } catch { /* grades in the list are a nicety */ }
  }

  // ───────── lines ─────────
  async loadCues(at: number) {
    const { item } = this.s
    if (!item) return
    const token = ++this.cueToken
    const track = pickTrack(item)
    const tr = item.subtitles.find((s) => s.id === item.translationSubtitleId && s.id !== track?.id)
    this.cueKey = `${track?.id}/${track?.offsetMs}/${item.translationSubtitleId}/${item.subtitles.find((s) => s.id === item.translationSubtitleId)?.offsetMs}`
    if (!track) return this.set({ cues: [], cuesState: 'none', line: null, translations: [] })
    if (!this.s.cues.length) this.set({ cuesState: 'loading' })
    try {
      const [cues, translations] = await Promise.all([
        window.yokuyo.subtitles.cues(this.mediaId, track.id),
        tr ? window.yokuyo.subtitles.cues(this.mediaId, tr.id).catch(() => []) : Promise.resolve([]),
      ])
      if (token !== this.cueToken || this.disposed) return
      this.cancel()
      this.lines.clear()
      this.pending.clear()
      this.set({ cues, translations, cuesState: cues.length ? 'ready' : 'none', take: null, phase: 'idle', karaoke: new Map(), line: null })
      if (cues.length) this.setIndex(clamp(cueAt(cues, at + 0.05), 0, cues.length - 1), true)
    } catch (e) {
      if (token !== this.cueToken) return
      this.set({ cuesState: 'error' })
      app().fail(e)
    }
  }

  translationFor(cue: Cue): string {
    const list = this.s.translations
    if (!list.length) return ''
    const out: string[] = []
    for (let i = Math.max(0, cueAt(list, cue.start) - 1); i < list.length && list[i].start < cue.end; i++) {
      const overlap = Math.min(cue.end, list[i].end) - Math.max(cue.start, list[i].start)
      if (overlap > 0.4 * Math.min(cue.end - cue.start, list[i].end - list[i].start)) out.push(list[i].text)
    }
    return out.join(' ').replace(/\s*\n\s*/g, ' ')
  }

  private setIndex(index: number, force = false) {
    const { cues } = this.s
    if (!cues[index] || (index === this.s.index && !force)) return
    const cached = this.lines.get(cues[index].id) ?? null
    this.set({ index, line: cached, mora: null, ...(this.s.phase === 'result' ? { phase: 'idle' as const, take: null } : {}) })
    void this.ensureLine(index)
    void this.ensureLine(index + 1)
  }

  private textFor(text: string): Promise<LineText | null> {
    if (!text.trim()) return Promise.resolve(null)
    let p = this.texts.get(text)
    if (!p) {
      p = engine.analyzeText(text.replace(/\s*\n\s*/g, ' ')).catch(() => null)
      this.texts.set(text, p)
      if (this.texts.size > 600) this.texts.delete(this.texts.keys().next().value!)
    }
    return p
  }

  private samplesOf(cue: Cue): Promise<Float32Array | undefined> {
    return engine.loadSamples(this.s.item!.analysisUrl, cue.start, cue.end).catch(() => undefined)
  }

  private build(cue: Cue, text: LineText | null, track: PitchTrack | null, settled: boolean, samples?: Float32Array): LineData {
    const curve = track ? engine.toSemitones(track, cue.start, cue.end) : { points: [], centreHz: 0 }
    const n = text?.morae.length ?? 0
    let timings: MoraTiming[] = []
    if (text && n) {
      if (track) timings = engine.alignMorae(text, track, cue.start, cue.end, cue.words, samples)
      if (timings.length !== n) {
        const step = (cue.end - cue.start) / n
        timings = text.morae.map((_, i) => ({ start: cue.start + i * step, end: cue.start + (i + 1) * step }))
      }
    }
    return {
      cue, text, kana: text ? writtenMorae(text) : [], timings, points: curve.points, centreHz: curve.centreHz, settled,
      voiced: curve.points.some((p) => p.st !== null),
      heights: moraHeights(curve.points, timings), range: stRange([curve.points]),
    }
  }

  ensureLine(index: number): Promise<LineData | null> {
    const cue = this.s.cues[index]
    if (!cue) return Promise.resolve(null)
    const have = this.lines.get(cue.id)
    if (have?.settled) return Promise.resolve(have)
    const running = this.pending.get(cue.id)
    if (running) return running
    const token = this.cueToken
    const p = (async () => {
      const text = await this.textFor(cue.text)
      if (token !== this.cueToken || this.disposed) return null
      const track = this.track
      const settled = this.s.analysis.status === 'done'
      // The sound itself places the kana more exactly than pitch alone, above all over music.
      const samples = track && text?.morae.length && cue.end - cue.start < 30 ? await this.samplesOf(cue) : undefined
      if (token !== this.cueToken || this.disposed) return null
      const line = this.build(cue, text, track, settled, samples)
      this.lines.set(cue.id, line)
      if (this.lines.size > 300) this.lines.delete(this.lines.keys().next().value!)
      this.set({ version: this.s.version + 1, ...(this.s.cues[this.s.index]?.id === cue.id ? { line } : {}) })
      return line
    })().catch((e: unknown) => { console.error(e); return null }).finally(() => {
      this.pending.delete(cue.id)
      // The analysis may have finished while this line was being prepared.
      if (this.lines.get(cue.id)?.settled === false && this.s.analysis.status === 'done' && token === this.cueToken && !this.disposed) void this.ensureLine(index)
    })
    this.pending.set(cue.id, p)
    return p
  }
  cachedLine(index: number): LineData | null {
    const cue = this.s.cues[index]
    return cue ? this.lines.get(cue.id) ?? null : null
  }

  /** Grading needs the original's pitch for this line, even when the full analysis has not got here yet. */
  private async referenceFor(index: number): Promise<{ line: LineData; track: PitchTrack } | null> {
    const cue = this.s.cues[index]
    const item = this.s.item
    if (!cue || !item) return null
    if (this.track && this.s.analysis.status === 'done') {
      const line = await this.ensureLine(index)
      return line && { line, track: this.track }
    }
    const from = Math.max(0, cue.start - 0.5)
    const local = await engine.analyzeSamples(await engine.loadSamples(item.analysisUrl, from, cue.end + 0.5), 16000)
    const track: PitchTrack = { ...local, startSec: from + local.startSec }
    const line = this.build(cue, await this.textFor(cue.text), track, true, await this.samplesOf(cue))
    this.lines.set(cue.id, line)
    this.set({ version: this.s.version + 1, ...(this.s.index === index ? { line } : {}) })
    return { line, track }
  }

  // ───────── analysis ─────────
  async analyse(at = this.media.currentTime) {
    const item = this.s.item
    if (!item) return
    this.set({ analysis: { status: 'loading', fraction: 0 } })
    try {
      const saved = await window.yokuyo.analysis.load(this.mediaId).catch(() => null)
      await engine.init()
      if (this.disposed) return
      const cached = saved ? engine.deserializeTrack(saved) : null
      if (cached) this.track = cached
      else {
        this.set({ analysis: { status: 'running', fraction: 0 } })
        let last = 0
        this.track = await engine.analyzeMedia(item.analysisUrl, {
          durationSec: item.durationSec, priorityTime: at, signal: this.abort.signal,
          onProgress: ({ fraction, partial }) => {
            if (this.disposed) return
            this.track = partial
            this.set({ analysis: { status: 'running', fraction } })
            if (performance.now() - last < 350) return
            last = performance.now()
            this.refreshNearby()
          },
        })
        if (this.disposed) return
        window.yokuyo.analysis.save(this.mediaId, engine.serializeTrack(this.track)).catch(() => {})
      }
      this.set({ analysis: { status: 'done', fraction: 1 } })
      for (const [k, l] of this.lines) if (!l.settled) this.lines.delete(k)
      this.refreshNearby()
    } catch (e) {
      if (this.disposed) return
      this.set({ analysis: { status: 'error', fraction: 0, error: message(e) } })
    }
  }
  private refreshNearby() {
    const { index } = this.s
    for (let i = index - 1; i <= index + 3; i++) void this.ensureLine(i)
  }

  // ───────── the clock the stage follows ─────────
  playhead(): number | null {
    const { phase, cues, index } = this.s
    if (this.takeClock && this.ctx) {
      const { startedAt, from, view } = this.takeClock
      return view.cue.start + (from + this.ctx.currentTime - startedAt - view.offset) * view.rate
    }
    if (phase === 'recording' && this.shadow) {
      const s = this.shadow
      if (s.onsetTake === null) return s.start
      return s.onsetRef + (s.lastT + (performance.now() - s.lastAt) / 1000 - s.onsetTake) * s.rate
    }
    if (phase === 'ready' || phase === 'scoring') return null
    const t = this.media.currentTime
    if (this.s.phase === 'result' && !this.s.playing) return null
    if (settings().mode === 'karaoke') return t
    const cue = cues[index]
    // Standing still before or after the line, there is no progress to show.
    if (!cue || (!this.s.playing && (t < cue.start + 0.08 || t > cue.end))) return null
    return t
  }
  /** true while pixels change without a state change */
  animating(): boolean {
    const { playing, phase, analysis } = this.s
    return playing || !!this.takeClock || phase === 'recording' || phase === 'karaoke' || phase === 'countin' || analysis.status === 'running' || performance.now() - this.revealAt < 1600
  }
  waitingForVoice() { return this.s.phase === 'recording' && this.shadow?.onsetTake === null }

  /** The learner's own centre pitch: remembered from earlier takes, corrected as they speak. */
  voiceCentre(): number {
    const n = this.heard.length
    if (!n) return this.voiceHz || 180
    const now = median(this.heard)
    if (!this.voiceHz) return now
    // A very different voice (someone else at the mic) should not have to drag the old average along.
    const k = Math.abs(Math.log2(now / this.voiceHz)) > 0.4 ? 1 : Math.min(1, n / 80)
    return lerp(this.voiceHz, now, k)
  }
  liveSt(hz: number, line: LineData | null): number {
    if (settings().songMode && line?.centreHz) {
      let st = 12 * Math.log2(hz / line.centreHz)
      const mid = (line.range.lo + line.range.hi) / 2
      while (st - mid > 6) st -= 12
      while (st - mid < -6) st += 12
      return st
    }
    return 12 * Math.log2(hz / this.voiceCentre())
  }
  private noteVoice(hz: number) {
    this.heard.push(hz)
    if (this.heard.length > 400) this.heard.shift()
  }
  private rememberVoice() {
    if (this.heard.length < 30) return
    this.voiceHz = this.voiceCentre()
    localStorage.setItem(VOICE_KEY, this.voiceHz.toFixed(1))
  }

  // ───────── playback ─────────
  private async seek(t: number) {
    const m = this.media
    const to = clamp(t, 0, Number.isFinite(m.duration) ? m.duration : Infinity)
    if (Math.abs(m.currentTime - to) < 0.004 && !m.seeking) return
    await new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); m.removeEventListener('seeked', done); resolve() }
      const timer = setTimeout(done, 4000)
      m.addEventListener('seeked', done)
      m.currentTime = to
    })
  }
  private async play(volume = 1) {
    this.media.volume = volume
    this.media.playbackRate = settings().playbackRate
    try { await this.media.play() } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      throw e
    }
  }
  /** Plays part of the media; false if something else took over meanwhile. */
  private async playRange(start: number, end: number, run: number): Promise<boolean> {
    this.media.pause()
    await this.seek(Math.max(0, start))
    if (run !== this.run) return false
    await this.play()
    while (run === this.run && !this.media.ended && this.media.currentTime < end) {
      if (this.media.paused) return false
      await wait(12)
    }
    if (run !== this.run) return false
    this.media.pause()
    return true
  }

  /** Follows the spoken line while the media plays, and loops it when asked. */
  private follow() {
    const { cues, index, playing, phase, loop } = this.s
    if (!playing || !cues.length || (phase !== 'idle' && phase !== 'karaoke')) return
    const t = this.media.currentTime
    const cue = cues[index]
    if (phase === 'idle' && loop && cue && t >= cue.end + PAD) {
      this.media.currentTime = Math.max(0, cue.start - PAD)
      return
    }
    if (loop && phase === 'idle') return
    const at = cueAt(cues, t + 0.03)
    if (at >= 0 && at !== index) this.setIndex(at)
  }

  /** Stops whatever is going on: playback, recording, a countdown. */
  cancel() {
    this.run++
    this.media.pause()
    this.stopTake()
    this.shadow = null
    this.skipCountdown = null
    for (const m of this.recordingOn) this.micIdle = Promise.allSettled([this.micIdle, m.stopRecording()])
    this.recordingOn.clear()
    this.set({ hearing: null, countIn: 0, advancing: false, ...(FLOW.includes(this.s.phase) ? { phase: 'idle' as const } : {}) })
    return this.run
  }

  togglePlay() {
    const { phase, playing } = this.s
    if (phase === 'karaoke') return void this.finishKaraoke()
    if (FLOW.includes(phase)) return void this.cancel()
    if (playing || this.takeClock) return void this.cancel()
    this.cancel()
    if (phase === 'result' || phase === 'summary') this.set({ phase: 'idle', take: null })
    if (this.media.ended) this.media.currentTime = 0
    this.play().catch((e) => app().fail(e))
  }

  async select(index: number, play = false) {
    const { cues, playing } = this.s
    const cue = cues[index]
    if (!cue) return
    const run = this.cancel()
    this.set({ phase: 'idle', take: null })
    this.live = []
    this.setIndex(index, true)
    await this.seek(Math.max(0, cue.start - 0.02))
    if (run === this.run && (play || playing)) await this.play().catch((e) => app().fail(e))
  }
  step(d: number) { void this.select(clamp(this.s.index + d, 0, this.s.cues.length - 1)) }

  async scrub(t: number) {
    const { playing, phase } = this.s
    if (FLOW.includes(phase) || this.takeClock) this.cancel()
    if (phase === 'result' || phase === 'summary') this.set({ phase: 'idle', take: null })
    this.media.currentTime = t
    const at = cueAt(this.s.cues, t + 0.03)
    if (at >= 0) this.setIndex(at)
    if (playing && this.media.paused) await this.play().catch(() => {})
  }
  toggleLoop() { this.set({ loop: !this.s.loop }) }

  // ───────── microphone ─────────
  async openMic(): Promise<MicSession | null> {
    const { mic } = this.s
    if (mic.session) return mic.session
    if (mic.status === 'opening') {
      while (this.s.mic.status === 'opening' && !this.disposed) await wait(40)
      return this.s.mic.session
    }
    this.set({ mic: { status: 'opening', session: null } })
    try {
      const session = await openMic(settings().micDeviceId)
      if (this.disposed) { void session.close(); return null }
      session.onFrame((f) => {
        // Follows quiet moments quickly and loud ones very slowly.
        this.noiseDb += (f.rmsDb - this.noiseDb) * (f.rmsDb < this.noiseDb ? 0.2 : 0.002)
      })
      this.set({ mic: { status: 'open', session, label: session.label } })
      return session
    } catch (e) {
      this.set({ mic: { status: 'problem', problem: micProblem(e), session: null } })
      if (FLOW.includes(this.s.phase)) app().toast(MIC_HELP[micProblem(e)], 'error')
      return null
    }
  }
  async reopenMic() {
    if (FLOW.includes(this.s.phase)) this.cancel()
    const { session } = this.s.mic
    this.set({ mic: { status: 'closed', session: null } })
    await this.micIdle
    await Promise.allSettled([session?.close(), this.second?.close()])
    this.second = null
    await this.openMic()
  }

  // ───────── listen, then repeat ─────────
  /** The one big button (R): starts, skips ahead to the recording, or stops it. */
  main() {
    const { phase, cues } = this.s
    if (!cues.length) return
    if (phase === 'recording') { this.stopShadow?.(); return }
    if (phase === 'listen') { this.skipListen?.(); return }
    if (phase === 'karaoke') return void this.finishKaraoke()
    if (phase === 'countin') return void this.cancel()
    if (phase === 'ready') { this.skipCountdown?.(); return }
    if (phase === 'scoring' || phase === 'finishing') return
    const go = settings().mode === 'karaoke' ? this.startKaraoke() : this.startShadow()
    go.catch((e: unknown) => {
      this.cancel()
      app().fail(e)
    })
  }
  private stopShadow: (() => void) | null = null
  private skipListen: (() => void) | null = null
  private skipCountdown: (() => void) | null = null

  async startShadow() {
    const run = this.cancel()
    const { index } = this.s
    const cue = this.s.cues[index]
    const rate = settings().playbackRate
    this.set({ take: null, mora: null, phase: 'listen' })
    this.live = []
    const session = await this.openMic()
    if (run !== this.run) return
    if (!session) return this.set({ phase: 'idle' })
    const reference = this.referenceFor(index)
    reference.catch(() => {})

    let skipped = false
    this.skipListen = () => { skipped = true; this.media.pause() }
    for (let i = 0; i < settings().repeatOriginal && !skipped; i++) {
      const played = await this.playRange(cue.start - PAD, cue.end + PAD, run)
      if (run !== this.run) return
      if (!played && !skipped) { this.skipListen = null; return this.set({ phase: 'idle' }) }
      if (i < settings().repeatOriginal - 1 && !skipped) await wait(350)
    }
    this.skipListen = null
    const ref = await reference
    if (run !== this.run) return
    if (!ref) return this.set({ phase: 'idle' })
    if (ref.line.voiced === false) {
      this.set({ phase: 'idle' })
      app().toast('No voice was found in this line of the original, so there is nothing to compare with.', 'info')
      return
    }

    const { countdown, countdownSec } = settings()
    this.set({ phase: 'ready', countIn: countdown ? clamp(Math.round(countdownSec), 1, 10) : 0 })
    if (countdown) await this.countDown(run)
    if (run !== this.run) return
    await this.tick(740, 0.09)
    await wait(140)
    await this.micIdle
    if (run !== this.run) return

    const onsetRef = ref.line.points.find((p) => p.st !== null)?.t ?? cue.start
    const lineSec = (cue.end - cue.start) / rate
    // Someone who speaks slowly also pauses longer than the original does in the middle of the line.
    const longestPause = longestGap(ref.line.points) / rate
    const shadow = { onsetTake: null as number | null, onsetRef, lastT: 0, lastAt: performance.now(), start: cue.start, rate }
    this.shadow = shadow
    this.heard = []
    const frames: LivePitchFrame[] = []
    let voicedRun = 0
    let quietSince: number | null = null
    let finish!: () => void
    const finished = new Promise<void>((r) => { finish = r })
    this.stopShadow = finish
    const off = session.onFrame((f) => {
      if (f.t < 0 || run !== this.run) return
      frames.push(f)
      shadow.lastT = f.t
      shadow.lastAt = performance.now()
      const voiced = f.hz > 0 && f.confidence > 0.4 && f.rmsDb > Math.max(this.noiseDb + 6, -58)
      voicedRun = voiced ? voicedRun + 1 : 0
      if (shadow.onsetTake === null && voicedRun >= 4) {
        const first = frames[frames.length - 4]
        shadow.onsetTake = first.t
        for (const g of frames.slice(-4)) { this.live.push({ t: onsetRef + (g.t - first.t) * rate, hz: g.hz }); this.noteVoice(g.hz) }
        this.redraw()
      } else if (shadow.onsetTake !== null) {
        this.live.push({ t: onsetRef + (f.t - shadow.onsetTake) * rate, hz: voiced ? f.hz : 0 })
        if (voiced) this.noteVoice(f.hz)
      }
      if (shadow.onsetTake === null) {
        if (f.t > lineSec + 6) finish()
        return
      }
      const spoken = f.t - shadow.onsetTake
      if (f.rmsDb < Math.max(this.noiseDb + 7, -54) && !voiced) quietSince ??= f.t
      else quietSince = null
      const patience = spoken < lineSec * 0.95 ? Math.max(1.2, longestPause * 1.8 + 0.4) : 0.8
      if (quietSince !== null && f.t - quietSince > patience) finish()
      if (spoken > lineSec * 1.8 + 1.5) finish()
    })
    this.recordingOn.add(session)
    try {
      await session.startRecording()
      if (run !== this.run) return
      this.set({ phase: 'recording' })
      const watchdog = (async () => {
        while (run === this.run && this.s.phase === 'recording') {
          await wait(250)
          if (performance.now() - shadow.lastAt > 2500) throw new Error('The microphone stopped sending sound. Check that it is still plugged in.')
        }
      })()
      await Promise.race([finished, watchdog])
      if (run !== this.run) return
      this.recordingOn.delete(session)
      this.set({ phase: 'scoring' })
      const recording = await session.stopRecording()
      if (run !== this.run) return
      const view = await this.score(ref, recording, { frames, rate, mode: 'shadow' })
      if (run !== this.run) return
      this.shadow = null
      this.showTake(view)
      this.maybeAdvance(view, run)
    } finally {
      off()
      this.stopShadow = null
    }
  }

  private async score(ref: { line: LineData; track: PitchTrack }, recording: Recording, o: { frames: LivePitchFrame[]; rate: number; mode: 'shadow' | 'karaoke'; takeOffset?: number }): Promise<TakeView> {
    const { cue, text } = ref.line
    const s = settings()
    const referenceSamples = await engine.loadSamples(this.s.item!.analysisUrl, cue.start, cue.end).catch(() => undefined)
    const result = await engine.scoreTake({
      reference: ref.track, start: cue.start, end: cue.end, take: recording, takeOffset: o.takeOffset, rate: o.rate,
      line: text ?? undefined, words: cue.words, referenceSamples,
      settings: { strictness: s.strictness, songMode: s.songMode, latencyMs: s.latencyMs },
    })
    const offset = o.takeOffset !== undefined ? o.takeOffset + s.latencyMs / 1000 : findTakeOffset(o.frames, result.yours, o.rate, recording.durationSec)
    const view: TakeView = { cue, line: ref.line, result, recording, offset, rate: o.rate, mode: o.mode, createdAt: Date.now() }
    if (!result.problem) {
      this.rememberVoice()
      const meta: Omit<TakeMeta, 'id' | 'audioUrl' | 'createdAt'> = {
        mediaId: this.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, mode: o.mode,
        total: result.total, grade: result.grade, parts: result.parts,
        morae: result.morae.map((m) => ({ kana: ref.line.kana[m.index] ?? '', score: m.score, deltaSt: m.deltaSt })).filter((m) => m.kana),
      }
      window.yokuyo.takes.save(meta, s.saveTakes ? engine.encodeWav(recording) : null).catch((e: unknown) => app().toast(`Your grade is here, but it could not be saved. ${message(e)}`, 'error'))
      const best = new Map(this.s.best)
      best.set(cue.id, Math.max(best.get(cue.id) ?? 0, result.total))
      this.set({ best })
    }
    return view
  }

  showTake(view: TakeView) {
    this.revealAt = performance.now()
    this.set({ take: view, phase: 'result', mora: null, line: view.line, version: this.s.version + 1 })
  }
  private async maybeAdvance(view: TakeView, run: number) {
    const { index, cues } = this.s
    if (!settings().autoAdvance || view.result.problem || !'SAB'.includes(view.result.grade) || index >= cues.length - 1) return
    this.set({ advancing: true })
    await wait(3000)
    if (run !== this.run || this.disposed) return
    this.nextAndPractise()
  }
  async nextAndPractise() {
    const { index, cues } = this.s
    if (index >= cues.length - 1) return
    await this.select(index + 1)
    this.main()
  }

  // ───────── speak along ─────────
  private stopKaraoke = false
  finishKaraoke() { this.stopKaraoke = true }

  async startKaraoke() {
    const run = this.cancel()
    const { index: from, cues } = this.s
    const rate = settings().playbackRate
    this.set({ take: null, mora: null, phase: 'countin', countIn: 3, karaoke: new Map(), karaokeFrom: from })
    this.live = []
    this.heard = []
    this.stopKaraoke = false
    const first = await this.openMic()
    if (run !== this.run) return
    if (!first) return this.set({ phase: 'idle', countIn: 0 })
    // Lines often follow each other without a pause. Two sessions on the same microphone take turns,
    // so the end of one line and the start of the next are both kept whole.
    this.second ??= await openMic(settings().micDeviceId).catch(() => null)
    if (this.disposed) { void this.second?.close(); return }
    if (run !== this.run) return
    for (let i = from; i < from + 4; i++) void this.ensureLine(i)
    await Promise.all([this.referenceFor(from).catch(() => null), this.seek(Math.max(0, cues[from].start - 0.7 * rate)), this.micIdle])
    for (let n = 3; n > 0; n--) {
      if (run !== this.run) return
      this.set({ countIn: n })
      await this.tick(n === 1 ? 880 : 587, 0.07)
      await wait(530)
    }
    if (run !== this.run) return

    interface Slot { session: MicSession; index: number; state: 'free' | 'starting' | 'on' | 'stopping'; mediaAt: number; frames: LivePitchFrame[] }
    const slots: Slot[] = [first, this.second].filter((x): x is MicSession => !!x).map((session) => ({ session, index: -1, state: 'free', mediaAt: 0, frames: [] }))
    const lag = settings().latencyMs / 1000
    const offs = slots.map((slot) => slot.session.onFrame((f) => {
      if (slot.state !== 'on' || f.t < 0 || run !== this.run) return
      slot.frames.push(f)
      const t = slot.mediaAt + (f.t - lag) * rate
      if (this.live.length && t <= this.live[this.live.length - 1].t) return
      const voiced = f.hz > 0 && f.confidence > 0.4 && f.rmsDb > -58
      this.live.push({ t, hz: voiced ? f.hz : 0 })
      if (voiced) this.noteVoice(f.hz)
      if (this.live.length > 4000) this.live.splice(0, 1000)
    }))
    let scoring: Promise<unknown> = Promise.resolve()
    let next = from
    const begin = async (slot: Slot, i: number) => {
      slot.state = 'starting'
      slot.index = i
      slot.frames = []
      this.recordingOn.add(slot.session)
      await slot.session.startRecording()
      // Ask the recording how old it is: the promise can resolve a little after the first sound.
      slot.mediaAt = this.media.currentTime - Math.max(0, slot.session.recordingTime?.() ?? 0) * rate
      slot.state = 'on'
    }
    const end = async (slot: Slot) => {
      const { index: i, mediaAt, frames } = slot
      slot.state = 'stopping'
      this.recordingOn.delete(slot.session)
      const rec = await slot.session.stopRecording()
      slot.state = 'free'
      if (run !== this.run) return
      scoring = scoring.then(async () => {
        if (run !== this.run) return
        const ref = await this.referenceFor(i)
        if (!ref?.line.voiced || run !== this.run) return
        const view = await this.score(ref, rec, { frames, rate, mode: 'karaoke', takeOffset: (cues[i].start - mediaAt) / rate })
        if (run !== this.run) return
        this.set({ karaoke: new Map(this.s.karaoke).set(view.cue.id, view), version: this.s.version + 1 })
      }).catch((e: unknown) => console.error('Could not grade a line', e))
    }

    try {
      let failure: unknown = null
      const guard = (p: Promise<void>) => void p.catch((e: unknown) => { failure = e })
      this.set({ phase: 'karaoke', countIn: 0 })
      await this.play(settings().guideVolume)
      let warmed = from
      for (;;) {
        if (run !== this.run) return
        if (failure) throw failure
        const t = this.media.currentTime
        const over = this.stopKaraoke || this.media.ended || this.media.paused
        for (const slot of slots) {
          if (slot.state !== 'on') continue
          const cue = cues[slot.index]
          // With only one session, make room for the next line as soon as this one is over.
          const tail = slots.length > 1 ? 0.45 : Math.min(0.45, Math.max(0, (cues[slot.index + 1]?.start ?? Infinity) - cue.end - 0.1))
          if (t >= cue.end + tail * rate || (over && t > cue.start + 0.5)) guard(end(slot))
          else if (over) { this.recordingOn.delete(slot.session); slot.state = 'stopping'; guard(slot.session.stopRecording().then(() => { slot.state = 'free' })) }
        }
        if (!over && next < cues.length && t >= cues[next].start - 0.4 * rate) {
          const free = slots.find((x) => x.state === 'free')
          if (t > cues[next].start + 0.4 * (cues[next].end - cues[next].start)) next++ // too late for this one
          else if (free) guard(begin(free, next++))
        }
        if (this.s.index >= warmed) for (warmed = this.s.index + 1, next = Math.max(next, 0); warmed < this.s.index + 4; warmed++) void this.ensureLine(warmed)
        const idle = slots.every((x) => x.state === 'free')
        if (idle && (over || (next >= cues.length && t > cues[cues.length - 1].end + 0.5))) break
        await wait(15)
      }
      this.media.pause()
      this.set({ phase: 'finishing' })
      await scoring
      if (run !== this.run) return
      this.set({ phase: this.s.karaoke.size ? 'summary' : 'idle' })
      if (!this.s.karaoke.size) app().toast('Stopped before a whole line was finished, so there is no grade yet.', 'info')
    } finally {
      offs.forEach((f) => f())
      this.media.volume = 1
    }
  }

  /** From the summary back to one line, with its curves. */
  async openTake(cueId: string) {
    const view = this.s.karaoke.get(cueId)
    const index = this.s.cues.findIndex((c) => c.id === cueId)
    if (!view || index < 0) return
    this.cancel()
    this.setIndex(index, true)
    this.showTake(view)
    await this.seek(view.cue.start)
  }
  backToSummary() {
    this.cancel()
    this.set({ phase: 'summary', take: null, mora: null })
  }
  closeSummary() { this.set({ phase: 'idle' }) }

  // ───────── listening back ─────────
  private audio(): AudioContext {
    this.ctx ??= new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }
  /** One beat a second from countIn down to zero. Ends early when skipped or cancelled. */
  private async countDown(run: number) {
    let skipped = false
    const skip = new Promise<void>((r) => { this.skipCountdown = () => { skipped = true; r() } })
    for (let n = this.s.countIn; n > 0 && !skipped && run === this.run; n--) {
      this.set({ countIn: n })
      void this.tick(520, 0.07)
      await Promise.race([wait(1000), skip])
    }
    if (run !== this.run) return
    this.skipCountdown = null
    this.set({ countIn: 0 })
  }
  private async tick(freq: number, sec: number) {
    const ctx = this.audio()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, ctx.currentTime)
    gain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + sec)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + sec)
    await wait(sec * 1000)
  }
  private stopTake() {
    this.takeClock = null
    if (this.source) {
      this.source.onended = null
      try { this.source.stop() } catch { /* already over */ }
      this.source = null
    }
  }
  private playSamples(samples: Float32Array, sampleRate: number, from: number, to: number, peak: number, run: number, view?: TakeView): Promise<boolean> {
    this.stopTake()
    const ctx = this.audio()
    const a = clamp(from, 0, samples.length / sampleRate)
    const len = Math.max(0.02, Math.min(to, samples.length / sampleRate) - a)
    const buffer = ctx.createBuffer(1, Math.max(1, samples.length), sampleRate)
    buffer.copyToChannel(new Float32Array(samples), 0)
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    // Bring quiet recordings up to about the level of the original.
    const level = Math.min(8, 0.75 / Math.max(0.02, peak))
    const at = ctx.currentTime + 0.02
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + 0.012)
    gain.gain.setValueAtTime(level, at + Math.max(0.013, len - 0.02))
    gain.gain.linearRampToValueAtTime(0, at + len)
    src.buffer = buffer
    src.connect(gain).connect(ctx.destination)
    src.start(at, a, len)
    this.source = src
    if (view) this.takeClock = { startedAt: at, from: a, view }
    this.redraw()
    return new Promise((resolve) => {
      const timer = setInterval(() => { if (run !== this.run) { clearInterval(timer); resolve(false) } }, 60)
      src.onended = () => {
        clearInterval(timer)
        if (this.source === src) { this.source = null; this.takeClock = null; this.redraw() }
        resolve(run === this.run)
      }
    })
  }

  async hear(what: 'original' | 'yours' | 'both') {
    const { take, cues, index, phase } = this.s
    if (FLOW.includes(phase)) return
    const cue = take?.cue ?? cues[index]
    if (!cue) return
    const run = this.cancel()
    try {
      if (what !== 'yours') {
        this.set({ hearing: 'original' })
        if (!(await this.playRange(cue.start - PAD, cue.end + PAD, run))) return
      }
      if (what !== 'original') {
        if (!take) return
        if (what === 'both') await wait(250)
        if (run !== this.run) return
        this.set({ hearing: 'yours' })
        const len = (cue.end - cue.start) / take.rate
        await this.playSamples(take.recording.samples, take.recording.sampleRate, take.offset - 0.15, take.offset + len + 0.6, take.recording.peak, run, take)
      }
    } catch (e) { app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }

  /** Any stretch of the original, for checking edited times. */
  async preview(start: number, end: number) {
    const run = this.cancel()
    await this.playRange(start, end, run).catch((e) => app().fail(e))
  }

  /** One kana, first the original, then yours. */
  async hearMora(i: number) {
    const { take, line } = this.s
    const l = take?.line ?? line
    const timing = l?.timings[i]
    if (!l || !timing || !this.s.item || FLOW.includes(this.s.phase)) return
    const run = this.cancel()
    this.set({ mora: i })
    const pad = 0.07
    try {
      const from = Math.max(0, timing.start - pad)
      const bit = await engine.loadSamples(this.s.item.analysisUrl, from, timing.end + pad)
      if (run !== this.run) return
      let peak = 0
      for (const v of bit) peak = Math.max(peak, Math.abs(v))
      this.set({ hearing: 'original' })
      if (!(await this.playSamples(bit, 16000, 0, bit.length / 16000, peak, run))) return
      if (take) {
        await wait(180)
        if (run !== this.run) return
        this.set({ hearing: 'yours' })
        const at = take.offset + (timing.start - take.cue.start + (take.result.morae[i]?.deltaSec ?? 0)) / take.rate
        await this.playSamples(take.recording.samples, take.recording.sampleRate, at - pad, at + (timing.end - timing.start) / take.rate + pad, take.recording.peak, run)
      }
    } catch (e) { app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }
  clearMora() { this.set({ mora: null }) }
  setTiming(timing: 'aligned' | 'raw') { this.set({ timing }); this.redraw() }

  // ───────── subtitles ─────────
  private keep(item: MediaItem) { app().putItem(item); this.useItem(item) }
  async useTrack(id: string) { this.keep(await window.yokuyo.library.update(this.mediaId, { activeSubtitleId: id })) }
  async useTranslation(id: string) { this.keep(await window.yokuyo.library.update(this.mediaId, { translationSubtitleId: id || undefined })) }
  async nudge(deltaMs: number) {
    const track = this.s.item && pickTrack(this.s.item)
    if (track) this.keep(await window.yokuyo.subtitles.setOffset(this.mediaId, track.id, track.offsetMs + deltaMs))
  }
  async addSubtitleFiles() {
    const paths = await window.yokuyo.dialogs.pickSubtitles()
    if (paths.length) this.keep(await window.yokuyo.subtitles.addFiles(this.mediaId, paths))
  }
  async removeTrack(id: string) { this.keep(await window.yokuyo.subtitles.remove(this.mediaId, id)) }

  async findPhrases() {
    if (this.s.finding) return
    this.set({ finding: true })
    try { await this.cutAtPauses() } catch (e) { app().fail(e) } finally { this.set({ finding: false }) }
  }
  private async cutAtPauses() {
    while (this.s.analysis.status === 'running' || this.s.analysis.status === 'loading') {
      await wait(200)
      if (this.disposed) return
    }
    if (!this.track) throw new Error('The sound could not be analysed, so there are no pauses to cut at.')
    const cues = engine.findPhrases(this.track)
    if (!cues.length) {
      app().toast('No speech was found in this file.', 'info')
      return
    }
    const { item, trackId } = await window.yokuyo.subtitles.saveCues(this.mediaId, 'Phrases by pauses', 'ja', cues)
    this.keep(item)
    if (item.activeSubtitleId !== trackId) await this.useTrack(trackId)
    app().toast(`Found ${cues.length.toLocaleString()} phrases`, 'good')
  }

  /** Changes go to a track of their own; the subtitles you brought stay as they were. */
  async saveCues(cues: Cue[], at: number) {
    const item = this.s.item
    if (!item) return
    const track = pickTrack(item)
    const own = !!track && (track.label.startsWith('Edited') || track.origin === 'generated')
    const taken = item.subtitles.filter((s) => s.label.startsWith('Edited')).length
    const label = own ? track.label : taken ? `Edited ${taken + 1}` : 'Edited'
    this.cancel()
    this.media.currentTime = at
    const saved = await window.yokuyo.subtitles.saveCues(this.mediaId, label, track?.lang ?? 'ja', cues, own ? track.id : undefined)
    let next = saved.item
    const now = next.subtitles.find((s) => s.id === saved.trackId)
    // The cues already contain the old nudge.
    if (now?.offsetMs) next = await window.yokuyo.subtitles.setOffset(this.mediaId, saved.trackId, 0)
    if (next.activeSubtitleId !== saved.trackId) next = await window.yokuyo.library.update(this.mediaId, { activeSubtitleId: saved.trackId })
    app().putItem(next)
    this.set({ item: next })
    await this.loadCues(at)
  }

  // ───────── Anki ─────────
  async sendToAnki(mode: 'new' | 'update-last') {
    const { take, cues, index, line } = this.s
    const cue = take?.cue ?? cues[index]
    if (!cue) return
    const text = take?.line.text ?? line?.text
    await window.yokuyo.anki.send({
      mode, mediaId: this.mediaId, start: cue.start, end: cue.end, sentence: cue.text.replace(/\n/g, ''),
      sentenceFurigana: text ? ankiFurigana(text) : undefined, translation: this.translationFor(cue) || undefined,
    })
    app().toast(mode === 'new' ? 'Added a new card to Anki' : 'Added this line to your last card', 'good')
  }
}

export function karaokeAverage(views: TakeView[]) {
  const good = views.filter((v) => !v.result.problem)
  const total = good.length ? good.reduce((a, v) => a + v.result.total, 0) / good.length : 0
  return { total, grade: gradeFor(total), graded: good.length }
}
