import { createStore } from 'zustand/vanilla'
import type { AnkiRequest, AnkiWord, Cue, CurvePoint, Grading, LineText, LivePitchFrame, MediaItem, MicSession, MoraTiming, PitchTrack, PracticeMode, Reading, Recording, SaidMora, Speaker, Settings, SubtitleTrack, TakeMeta, TakeResult, VoiceProfile, WordRange } from '@shared/types'
import { keepRecording, LEAD } from '@engine/core/turns'
import { octaveShift, voiceProfile } from '@engine/core/voice'
import { asSaid } from '@engine/text/said'
import { engine } from '@/lib/engine'
import { hearLine, lineReadings, setReading, worthHearing } from '@/lib/readings'
import { clamp, findTakeOffset, lerp, longestGap, median, moraHeights, revive, stRange } from '@/lib/geometry'
import { mine } from '@/anki/mine'
import { ankiFurigana, writtenMorae } from '@/lib/kana'
import { gradeFor, message } from '@/lib/format'
import { covers, decodeWav, isFinished, moraInTake, sameRange, sliceLine, takesWith, takeToLine, trimRange, wordsInTake } from '@/lib/words'
import { compareHeard, otherReadings, type Heard } from '@/lib/heard'
import { addMarks, blindRound, fadeShare, loopOver, matches, nextRate, pauseAfter, slowStart, weakSpots, type LoopState, type Tally, type WeakSpot } from '@/lib/loop'
import { LiveJudge, type LiveMark, type LiveTally } from '@/lib/karaoke'
import { beatsBetween, beatsOf, playTick, type Beat, type BeatKind } from '@/lib/metronome'
import { pickMorae, pickText } from '@/lib/wordgraph'
import { savedMorae, spanOfTake } from '@/lib/habits'
import { loadTake } from '@/lib/thennow'
import { isEmulating, learnerHz, profileOf, rememberLearnerHz, semitones, shiftTo, speakerOf } from '@/lib/speakers'
import { analyzing, rephrase } from '@/lib/rephrase'
import { ENOUGH, SHORTEST, measureOf } from '@/lib/looped'
import { keepGraph, keepLooped } from '@/review/looped'
import { MIC_HELP, micProblem, openMic } from '@/lib/mic'
import type { MicProblem } from '@/lib/mic'
import { cueAt, textDuring } from '@/lib/lineTimes'
import { attach } from '@/lib/player'
import { useApp } from '@/store/app'

export type Phase =
  | 'idle' | 'listen' | 'ready' | 'recording' | 'scoring' | 'result'
  | 'countin' | 'karaoke' | 'finishing' | 'summary' | 'loop'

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
  /** the text was hidden while this was said */
  byEar?: boolean
  /** set when only these words of the line were practised; `cue` and `line` then cover just them */
  part?: WordRange
  /** set when the line was said alone and graded the usual way */
  alone?: Grading
}
/** what to listen to; `corrected` is the learner's own voice with the original's melody */
export type Hear = 'original' | 'yours' | 'corrected' | 'both'
export interface StudioState {
  item: MediaItem | null
  loadError: string | null
  mediaError: string | null
  cues: Cue[]
  cuesState: 'loading' | 'ready' | 'error' | 'none'
  translations: Cue[]
  index: number
  /** the current line; just the picked words while those are being practised. wholeLine() always has all of it */
  line: LineData | null
  /** bumps whenever something the canvas draws has changed */
  version: number
  phase: Phase
  playing: boolean
  loop: boolean
  /** loop mode: how far it is; null while it isn't running */
  rounds: LoopState | null
  /** a round of the loop without the curves and the marks: they are out of sight, or shown now that it is over */
  graph: 'hidden' | 'shown' | null
  /** which recording around a loop is being made */
  check: 'before' | 'after' | null
  /** the running loop ends with a recording to compare */
  comparing: boolean
  /** the recordings around the loop that just ended; `after` is the take on screen */
  compare: { before: TakeView; after: TakeView; rounds: number } | null
  /** what was missed again and again in the loop that just ended; empty when nothing was */
  weak: { cueId: string; spots: WeakSpot[] } | null
  analysis: { status: 'loading' | 'running' | 'done' | 'error'; fraction: number; error?: string }
  mic: { status: 'closed' | 'opening' | 'open' | 'problem'; problem?: MicProblem; label?: string; session: MicSession | null }
  take: TakeView | null
  timing: 'aligned' | 'raw'
  mora: number | null
  hearing: 'original' | 'yours' | 'corrected' | 'first' | null
  countIn: number
  karaoke: Map<string, TakeView>
  karaokeFrom: number
  /** live feedback of this round of speaking along; null when it is off or nothing was judged yet */
  tally: LiveTally | null
  best: Map<string, number>
  /** the words of the current line picked for listening or practice */
  pick: WordRange | null
  /** every saved take of this media, newest first */
  history: TakeMeta[]
  advancing: boolean
  finding: boolean
  /** what Whisper understood of the takes of this session; it never touches a grade */
  heard: Map<TakeView, Heard>
  /** the voice in this recording; null until it has been measured, or when there is hardly any */
  voice: VoiceProfile | null
  /** lines whose text may be seen although the text is hidden: said already, or looked at */
  seen: Set<string>
  /** the words of the current line that are open in the dictionary */
  looking: { cue: Cue; text: LineText; pick: WordRange } | null
}

const PAD = 0.06
const MIC_GONE = 'The microphone stopped sending sound. Check that it is still plugged in.'
/** Hz of the beeps before the learner speaks */
const BEEP = { go: 740, count: 520 }
const FLOW: Phase[] = ['listen', 'ready', 'recording', 'scoring', 'countin', 'karaoke', 'finishing', 'loop']
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const settings = () => useApp.getState().settings
const app = () => useApp.getState()
const loudest = (samples: Float32Array) => samples.reduce((a, v) => Math.max(a, Math.abs(v)), 0)

/** The lines to practise. Subtitles known to be in another language are only a translation, unless they were picked on purpose. */
export function pickTrack(item: MediaItem): SubtitleTrack | undefined {
  return item.subtitles.find((s) => s.id === item.activeSubtitleId) ?? item.subtitles.find((s) => s.lang.startsWith('ja')) ?? item.subtitles.find((s) => s.lang === 'und')
}

/** Whether edited lines are saved in this track itself. Others are left as they are, and the lines go to a new track. */
export const keepsEdits = (track: SubtitleTrack) => track.label.startsWith('Edited') || track.origin === 'generated' || track.origin === 'whisper'

export class StudioController {
  readonly media = document.createElement('video')
  readonly store = createStore<StudioState>(() => ({
    item: null, loadError: null, mediaError: null, cues: [], cuesState: 'loading', translations: [], index: 0, line: null, version: 0,
    phase: 'idle', playing: false, loop: false, rounds: null, graph: null, check: null, comparing: false, compare: null, weak: null, analysis: { status: 'loading', fraction: 0 },
    mic: { status: 'closed', session: null }, take: null, timing: 'aligned', mora: null, hearing: null, countIn: 0,
    karaoke: new Map(), karaokeFrom: 0, tally: null, best: new Map(), pick: null, history: [], advancing: false, finding: false, heard: new Map(), voice: null, seen: new Set(), looking: null,
  }))

  /** the voice being recorded right now, on the media clock */
  live: { t: number; hz: number; loud?: boolean }[] = []
  /** the voice in the round before, on the current line, until the new one gets there */
  ghost: { cueId: string; points: CurvePoint[] } | null = null
  /** when a verdict reveal started, for the lighting-up sequence */
  revealAt = 0
  track: PitchTrack | null = null

  private disposed = false
  /** plays on once Settings are closed */
  private held = false
  private detach = () => {}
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
  private source: { stop: () => void } | null = null
  /** the original's way out of the audio context, at the volume from the settings */
  private guide: GainNode | null = null
  /** what is being played by the audio context, and the media time that belongs to each moment of it */
  private takeClock: { startedAt: number; from: number; at: (sec: number) => number } | null = null
  /** share of the volume setting the media plays at: less than 1 while speaking along */
  private share = 1
  private toldMuted = false
  /** the picked words as a line of their own, while they are being practised */
  private words: LineData | null = null
  /** takes of this session, newest first, and saved ones that were opened again to find a word in them */
  private recent: { view: TakeView; id?: string }[] = []
  private reopened = new Map<string, TakeView>()
  /** `zero`: where the line starts in the recording. Known after a countdown; otherwise the voice decides, and until then it is null */
  private shadow: { zero: number | null; heard: boolean; lastT: number; lastAt: number; start: number; rate: number } | null = null
  /** the frames behind `live` while nothing is being recorded, one for each */
  private trail: LivePitchFrame[] = []
  /** the silence after a round of the loop, in which the learner may still be speaking */
  private pause: { from: number; at: number } | null = null
  /** the loop has a recording from before it, so it ends with another one */
  private wrap: 'none' | 'wanted' | 'now' = 'none'
  /** the loop's own speed while it works its way up to the one from the settings */
  private pace: number | null = null
  /** how each kana went in the rounds of this loop, and which of the line's kana the first one is */
  private tallies: { cueId: string; first: number; list: Tally[] } | null = null
  /** the name under which the line of this loop was put down for another day */
  private looped: Promise<string | null> | null = null
  private judge: LiveJudge | null = null
  private beatCache = new WeakMap<MoraTiming[], Partial<Record<BeatKind, Beat[]>>>()
  /** where the metronome was at its last look, and up to where its ticks have been sent out, in media time */
  private ticked: { head: number; until: number } | null = null
  private cueToken = 0
  private noiseDb = -60
  private voiceHz = learnerHz()
  private heard: number[] = []
  private savedPos = -1
  private cueKey = ''
  private listening: Promise<unknown> = Promise.resolve()
  private later = 0
  private lastEdit = ''

  constructor(readonly mediaId: string, private readonly startAt?: number, private readonly options: { /** never emulate the speaker, as in the review, whose scores are about words */ plain?: boolean; /** says the line without hearing it first, and nothing is saved */ cold?: boolean; /** loops one of many lines: how often, whatever Loop mode does with a single one */ rounds?: () => number } = {}) {
    this.media.preload = 'auto'
    this.media.playsInline = true
    this.media.preservesPitch = true
    this.media.className = 'media-el'
    this.media.crossOrigin = 'anonymous' // so that a moment of the video can be kept as a picture
    this.loudness()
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
      const at = this.startAt ?? item.lastPositionSec ?? 0
      this.load(item, at)
      this.media.currentTime = at
      this.cleanup.push(useApp.subscribe((now, before) => {
        const next = now.items.find((i) => i.id === this.mediaId)
        if (next && next !== before.items.find((i) => i.id === this.mediaId)) this.useItem(next)
        if (now.settings.playbackRate !== before.settings.playbackRate) this.media.playbackRate = this.rate()
        if (now.settings.volume !== before.settings.volume || now.settings.muted !== before.settings.muted) this.loudness()
        if (now.settings.micDeviceId !== before.settings.micDeviceId) void this.reopenMic()
        if (now.settings.hearReadings !== before.settings.hearReadings) this.readAgain()
        if (now.settings.hideText !== before.settings.hideText) this.hideAgain()
        if (now.settings !== before.settings || now.speakers !== before.speakers) this.redraw()
        if (now.speakers !== before.speakers) this.shareVoice()
      }))
      // The review plays a word here and there; what was being watched stays where it was.
      if (!this.options.plain) window.yokuyo.library.update(this.mediaId, { lastOpenedAt: Date.now() }).then((i) => this.useItem(i), () => {})
      void this.loadCues(at)
      void this.analyze(at)
      void this.loadTakes()
      if (settings().onboarded) void this.openMic()
    } catch (e) { this.set({ loadError: message(e) }) }
  }

  dispose() {
    this.savePosition()
    this.cancel()
    clearTimeout(this.later)
    this.disposed = true
    this.abort.abort()
    this.cleanup.forEach((f) => f())
    this.media.pause()
    this.detach()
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
      this.media.playbackRate = this.rate()
      const at = this.startAt ?? this.s.item?.lastPositionSec ?? 0
      if (at && !this.media.currentTime) this.media.currentTime = at
      this.set({ mediaError: null })
    })
    on('error', () => {
      if (!this.media.getAttribute('src')) return
      this.set({ mediaError: this.media.error?.code === 4 ? 'This file could not be played. It may have been moved, or it uses a format Yokuyo can’t read.' : 'Playback stopped because the file could not be read.' })
      // Is the file still there at all?
      window.yokuyo.library.list().then((items) => { if (!this.disposed) useApp.setState({ items }) }, () => {})
    })
    const timer = setInterval(() => this.follow(), 40)
    this.cleanup.push(() => clearInterval(timer))
    const metronome = setInterval(() => this.keepTime(), 25)
    this.cleanup.push(() => clearInterval(metronome))
    const saver = setInterval(() => this.savePosition(), 10_000)
    this.cleanup.push(() => clearInterval(saver))
    this.cleanup.push(window.yokuyo.takes.onChange(() => void this.loadTakes()))
  }

  private load(item: MediaItem, at: number) {
    this.detach()
    this.detach = attach(this.media, item.mediaUrl, { at, onFail: (text) => this.set({ mediaError: text }) })
  }
  private reload(item: MediaItem) {
    const at = this.media.currentTime || this.startAt || item.lastPositionSec || 0
    this.set({ mediaError: null })
    this.load(item, at)
    this.media.currentTime = at
    this.media.playbackRate = this.rate()
  }
  async findAgain() {
    const item = await window.yokuyo.library.findAgain(this.mediaId)
    if (!item) return
    app().putItem(item)
    app().toast(`Found “${item.title}”`, 'good')
  }

  /** `mine`: the learner changed something here, which counts at once. */
  private useItem(item: MediaItem, mine = false) {
    const old = this.s.item
    this.set({ item })
    // A file that was found again plays from where the old one was.
    if (old && (old.mediaUrl !== item.mediaUrl || (old.missing && !item.missing))) this.reload(item)
    const key = (i: MediaItem | null) => {
      const t = i && pickTrack(i)
      return `${t?.id}/${t?.offsetMs}/${!!t?.timed}${!!t?.toPhrase}/${i?.translationSubtitleId}/${i?.subtitles.find((s) => s.id === i.translationSubtitleId)?.offsetMs}`
    }
    if (key(old) === key(item) && key(item) === this.cueKey) return
    clearTimeout(this.later)
    // Whisper can finish at any moment: a take that is being recorded or graded comes first, and the grades of a round stay until they were read.
    if (FLOW.includes(this.s.phase) || (!mine && (this.s.phase === 'summary' || (this.s.phase === 'result' && this.s.take?.mode === 'karaoke')))) this.later = window.setTimeout(() => { if (!this.disposed && this.s.item) this.useItem(this.s.item) }, 500)
    else void this.loadCues(this.media.currentTime)
  }

  private savePosition() {
    const t = this.media.currentTime
    if (this.options.plain || !this.s.item || !Number.isFinite(t) || Math.abs(t - this.savedPos) < 0.5) return
    this.savedPos = t
    window.yokuyo.library.update(this.mediaId, { lastPositionSec: t }).catch(() => {})
  }

  private async loadTakes() {
    try {
      const takes = await window.yokuyo.takes.list({ mediaId: this.mediaId })
      const best = new Map<string, number>()
      // A good word is not a good line.
      for (const t of takes) if (!t.part) best.set(t.cueId, Math.max(best.get(t.cueId) ?? 0, t.total))
      this.set({ best, history: takes })
      // A take that was deleted should not be heard again.
      const ids = new Set(takes.map((t) => t.id))
      this.recent = this.recent.filter((r) => !r.id || ids.has(r.id))
      for (const id of this.reopened.keys()) if (!ids.has(id)) this.reopened.delete(id)
    } catch { /* grades in the list are a nicety */ }
  }

  // ───────── lines ─────────
  async loadCues(at: number) {
    const { item } = this.s
    if (!item) return
    const token = ++this.cueToken
    const track = pickTrack(item)
    const tr = item.subtitles.find((s) => s.id === item.translationSubtitleId && s.id !== track?.id)
    this.cueKey = `${track?.id}/${track?.offsetMs}/${!!track?.timed}${!!track?.toPhrase}/${item.translationSubtitleId}/${item.subtitles.find((s) => s.id === item.translationSubtitleId)?.offsetMs}`
    if (!track) return this.set({ pick: null, cues: [], cuesState: 'none', line: null, translations: [] })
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
      // Line ids can mean other lines now, and saved takes are checked by their text.
      this.recent = []
      this.reopened.clear()
      this.set({ cues, translations, cuesState: cues.length ? 'ready' : 'none', take: null, phase: 'idle', karaoke: new Map(), heard: new Map(), seen: new Set(), line: null, pick: null })
      if (cues.length) this.setIndex(clamp(cueAt(cues, at + 0.05), 0, cues.length - 1), true)
      void this.measureVoice()
    } catch (e) {
      if (token !== this.cueToken) return
      this.set({ cuesState: 'error' })
      app().fail(e)
    }
  }

  translationFor(cue: Cue): string { return textDuring(this.s.translations, cue) }

  private setIndex(index: number, force = false) {
    const { cues } = this.s
    if (!cues[index] || (index === this.s.index && !force)) return
    const cached = this.lines.get(cues[index].id) ?? null
    this.words = null
    this.set({ index, line: cached, mora: null, pick: null, ...(this.s.phase === 'result' ? { phase: 'idle' as const, take: null } : {}) })
    void this.ensureLine(index)
    void this.ensureLine(index + 1)
  }

  /** said: how the synthetic voice read the line, which counts for more than the dictionary. */
  private textFor(text: string, said?: SaidMora[], readings?: Reading[]): Promise<LineText | null> {
    if (!text.trim()) return Promise.resolve(null)
    const key = said || readings ? `${text}\n${JSON.stringify([said, readings])}` : text
    let p = this.texts.get(key)
    if (!p) {
      p = engine.analyzeText(text.replace(/\s*\n\s*/g, ' '), false, readings).then((line) => (said ? asSaid(line, said) : line)).catch(() => null)
      this.texts.set(key, p)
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
      const text = await this.textFor(cue.text, cue.said, lineReadings(cue))
      if (token !== this.cueToken || this.disposed) return null
      const track = this.track
      const settled = this.s.analysis.status === 'done'
      // The sound itself places the kana more exactly than pitch alone, above all over music.
      const samples = track && text?.morae.length && cue.end - cue.start < 30 ? await this.samplesOf(cue) : undefined
      if (token !== this.cueToken || this.disposed) return null
      const hearing = !!track && settled && !!text && worthHearing(cue, true)
      let line = this.build(cue, text, track, settled && !hearing, samples)
      const show = () => {
        this.lines.set(cue.id, line)
        if (this.lines.size > 300) this.lines.delete(this.lines.keys().next().value!)
        this.set({ version: this.s.version + 1, ...(this.s.cues[this.s.index]?.id === cue.id ? { line: this.words ?? line } : {}) })
      }
      show()
      if (!hearing) return line
      // The line can be read already while the original is listened to for how its words are said.
      const other = await hearLine(this.s.item!, cue, track).catch((e: unknown) => { console.error('The line could not be listened to', e); return false })
      if (token !== this.cueToken || this.disposed) return null
      const now = other ? await this.textFor(cue.text, cue.said, lineReadings(cue)) : text
      if (token !== this.cueToken || this.disposed) return null
      line = now === text ? { ...line, settled: true } : this.build(cue, now, track, true, samples)
      if (now?.tokens.length !== text.tokens.length) this.unpick(cue)
      show()
      return line
    })().catch((e: unknown) => { console.error(e); return null }).finally(() => {
      this.pending.delete(cue.id)
      // The analysis may have finished while this line was being prepared.
      if (this.lines.get(cue.id)?.settled === false && this.s.analysis.status === 'done' && token === this.cueToken && !this.disposed) void this.ensureLine(index)
    })
    this.pending.set(cue.id, p)
    return p
  }
  /** Words are counted, so a pick means nothing once a line is cut into other words. */
  private unpick(cue: Cue) {
    if (this.s.cues[this.s.index]?.id !== cue.id || !this.s.pick) return
    this.words = null
    this.set({ pick: null })
  }
  /** Lines whose words are read another way now. */
  private readAgain(ids?: Set<string>) {
    for (const id of [...this.lines.keys()]) if (!ids || ids.has(id)) this.lines.delete(id)
    this.refreshNearby()
  }
  /** The learner says how a word of the current line is read; null leaves it to Yokuyo. */
  async chooseReading(token: number, kana: string | null) {
    const { cues, index, phase, take } = this.s
    const cue = cues[index]
    const text = this.wholeLine()?.text
    if (!cue || !text?.tokens[token] || !['idle', 'result'].includes(phase)) return
    this.cancel()
    const at = text.tokens.slice(0, token).reduce((n, t) => n + t.surface.length, 0)
    const same = setReading(this.mediaId, cues, cue, { at, text: text.tokens[token].surface }, kana)
    // What was graded was graded against the other kana.
    this.recent = this.recent.filter((r) => r.view.cue.id !== cue.id)
    this.reopened.clear()
    this.words = null
    if (take?.cue.id === cue.id) this.set({ take: null, phase: 'idle' })
    this.readAgain(new Set(same.map((c) => c.id)))
    const line = await this.ensureLine(index)
    if (line?.text && line.text.tokens.length !== text.tokens.length) this.unpick(cue)
  }

  cachedLine(index: number): LineData | null {
    const cue = this.s.cues[index]
    return cue ? this.lines.get(cue.id) ?? null : null
  }

  /** All of the current line, also while only some of its words are on the stage. */
  wholeLine(): LineData | null { return this.cachedLine(this.s.index) ?? (this.words ? null : this.s.line) }

  /** The pitch of just this stretch of the original. */
  private async trackAround(cue: Cue): Promise<PitchTrack> {
    const from = Math.max(0, cue.start - 0.5)
    const local = await engine.analyzeSamples(await engine.loadSamples(this.s.item!.analysisUrl, from, cue.end + 0.5), 16000)
    return { ...local, startSec: from + local.startSec }
  }
  /** Where the kana are in a line that is being edited and isn't one of the lines yet. */
  async readCue(cue: Cue): Promise<LineData> {
    const text = await this.textFor(cue.text, cue.said, lineReadings(cue))
    const done = this.s.analysis.status === 'done' && this.track
    const track = done || !text?.morae.length || cue.end - cue.start > 30 ? this.track : await this.trackAround(cue)
    return this.build(cue, text, track, false, track && text?.morae.length && cue.end - cue.start < 30 ? await this.samplesOf(cue) : undefined)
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
    const track = await this.trackAround(cue)
    await hearLine(item, cue, track).catch((e: unknown) => console.error('The line could not be listened to', e))
    const line = this.build(cue, await this.textFor(cue.text, cue.said, lineReadings(cue)), track, true, await this.samplesOf(cue))
    this.lines.set(cue.id, line)
    this.set({ version: this.s.version + 1, ...(this.s.index === index ? { line: this.words ?? line } : {}) })
    return { line, track }
  }

  // ───────── analysis ─────────
  async analyze(at = this.media.currentTime) {
    const work = this.findPitch(at)
    analyzing.set(this.mediaId, work)
    await work
    if (analyzing.get(this.mediaId) === work) analyzing.delete(this.mediaId)
  }
  private async findPitch(at: number) {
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
        await window.yokuyo.analysis.save(this.mediaId, engine.serializeTrack(this.track)).catch(() => {})
      }
      this.set({ analysis: { status: 'done', fraction: 1 } })
      for (const [k, l] of this.lines) if (!l.settled) this.lines.delete(k)
      this.refreshNearby()
      void this.measureVoice()
    } catch (e) {
      if (this.disposed) return
      this.set({ analysis: { status: 'error', fraction: 0, error: message(e) } })
    }
  }
  private refreshNearby() {
    const { index } = this.s
    for (let i = index - 1; i <= index + 3; i++) void this.ensureLine(i)
  }

  // ───────── the speaker's voice ─────────
  speaker(): Speaker | undefined { return speakerOf(app().speakers, this.mediaId) }
  emulating(): boolean { return !this.options.plain && isEmulating(app().speakers, settings(), this.mediaId) }
  /** The switch belongs to the speaker when this is one the learner follows. */
  async setEmulating(on: boolean) {
    const speaker = this.speaker()
    await (speaker ? window.yokuyo.speakers.update(speaker.id, { emulate: on }) : app().set({ emulate: on }))
  }
  /** How high, lively and fast this voice is, from lines all over the recording. */
  private async measureVoice() {
    const { cues, cuesState, analysis } = this.s
    const { track } = this
    if (!track || analysis.status !== 'done' || cuesState === 'loading') return
    const token = this.cueToken
    const lines = cues.length ? cues : engine.findPhrases(track)
    const step = Math.max(1, lines.length / 60)
    const some = Array.from({ length: Math.min(60, lines.length) }, (_, i) => lines[Math.floor(i * step)])
    const texts = await Promise.all(some.map((c) => this.textFor(c.text, c.said, lineReadings(c))))
    if (this.disposed || token !== this.cueToken) return
    this.set({ voice: voiceProfile(track, some, texts.map((t) => t?.morae.length)) })
    this.shareVoice()
  }
  /** Adds what was measured here to what is known about the speaker. */
  private shareVoice() {
    const { voice } = this.s
    const speaker = this.speaker()
    const old = speaker?.voices[this.mediaId]
    if (!voice || !speaker || (old && Math.abs(semitones(old.hz, voice.hz)) < 0.05 && old.voiced === voice.voiced && old.pace === voice.pace)) return
    window.yokuyo.speakers.update(speaker.id, { voices: { [this.mediaId]: voice } }).catch((e: unknown) => console.error('The voice could not be saved', e))
  }
  /** Whole octaves the learner stays away from the speaker in this line, in semitones; 'auto' when their own voice isn't known yet. */
  private shiftFor(line: LineData): number | 'auto' {
    // Asked for with every point that is drawn.
    const now = [line, settings(), app().speakers, this.s.voice, this.voiceHz]
    if (this.aim?.of.every((v, i) => v === now[i])) return this.aim.shift
    const shift = this.findShift(line)
    this.aim = { of: now, shift }
    return shift
  }
  private aim: { of: unknown[]; shift: number | 'auto' } | null = null
  private findShift(line: LineData): number | 'auto' {
    const speaker = this.speaker()
    const usual = ((speaker && profileOf(speaker)) ?? this.s.voice)?.hz
    // One octave for all lines of a speaker. A line far from their voice is somebody else's.
    const theirs = usual && line.centreHz && Math.abs(semitones(line.centreHz, usual)) < 7 ? usual : line.centreHz
    return shiftTo(theirs, this.voiceHz, settings().emulateHeight) ?? 'auto'
  }
  /** The middle of the voice to aim for in a line, in Hz; null while not emulating. */
  targetHz(line: LineData | null): number | null {
    if (!line?.centreHz || !this.emulating()) return null
    const shift = this.shiftFor(line)
    return line.centreHz * 2 ** ((shift === 'auto' ? octaveShift(semitones(this.voiceCentre(), line.centreHz)) : shift) / 12)
  }
  /** Room for the learner's own height next to the speaker's, while the two are compared as they are. */
  liveRange(line: LineData): { lo: number; hi: number } {
    const target = this.targetHz(line)
    if (!target || !this.live.length) return line.range
    const mine = clamp(semitones(this.voiceHz || this.voiceCentre(), target), -9, 9)
    return { lo: Math.min(line.range.lo, mine - 3), hi: Math.max(line.range.hi, mine + 3) }
  }

  // ───────── practising by ear ─────────
  /** Whether the text of a line has to stay out of sight. Phrases without text have nothing to hide. */
  hidden(cue: Cue | undefined): boolean {
    return !!cue && !this.options.plain && settings().hideText && !!cue.text.trim() && !this.s.seen.has(cue.id)
  }
  /** Shows the text of these lines although it is hidden elsewhere. */
  reveal(...cueIds: string[]) {
    if (cueIds.some((id) => !this.s.seen.has(id))) this.set({ seen: new Set([...this.s.seen, ...cueIds]), version: this.s.version + 1 })
  }
  private forget(cueId?: string) {
    this.set({ seen: new Set(cueId ? [...this.s.seen].filter((id) => id !== cueId) : []), version: this.s.version + 1 })
  }
  /** Hides the text of one line again, or of all of them. */
  hideAgain(cueId?: string) {
    this.forget(cueId)
    // Picked words, and a take with its marks, would give the line away.
    const { phase, cues, index } = this.s
    const here = settings().hideText && (!cueId || cueId === cues[index]?.id)
    if (here && !FLOW.includes(phase)) {
      this.cancel()
      this.live = []
    }
    if (here) this.set({ pick: null, looking: null, mora: null, version: this.s.version + 1, ...(phase === 'result' || phase === 'summary' ? { take: null, phase: 'idle' as const } : {}) })
  }

  // ───────── picked words ─────────
  /** Opens the picked words in the dictionary, or closes it. */
  lookUp(open = true) {
    const line = this.wholeLine()
    const { pick, phase } = this.s
    if (!open) return this.set({ looking: null })
    if (!line?.text || !pick || !['idle', 'result'].includes(phase)) return
    this.cancel()
    this.media.pause()
    this.set({ looking: { cue: line.cue, text: line.text, pick } })
  }
  /** Picks a run of words in the current line; null lets go of them and brings the whole line back. */
  pickWords(range: WordRange | null) {
    const { phase, take, pick } = this.s
    // The line is moving, or the voice is being recorded: a stray click should not cost the take.
    if (['countin', 'karaoke', 'finishing'].includes(phase) || (range && (phase === 'recording' || phase === 'scoring'))) return
    const text = this.wholeLine()?.text
    const next = range && text ? trimRange(text, range) : null
    if (range && !next) return
    // A take of the whole line, or of more words than these, stays: these can be heard in it.
    const drop = !!take?.part && !(next && covers(take.part, next))
    if (sameRange(next, pick) && !drop) return
    if (FLOW.includes(phase)) this.cancel()
    if (drop) this.live = []
    this.set({ pick: next, version: this.s.version + 1, ...(drop ? { take: null, phase: 'idle' as const, mora: null } : {}) })
  }

  /** Plays the picked words (or the given ones): the original, the learner's recording, or both in turn. */
  async hearWords(what: Hear, range: WordRange | null = this.s.pick): Promise<void> {
    if (!range) return this.hear(what)
    const { index, phase } = this.s
    const line = this.wholeLine()
    const words = line && sliceLine(line, range)
    if (FLOW.includes(phase) || !words) return
    const own = trimRange(line.text!, range)!
    const run = this.cancel()
    this.set({ mora: null })
    try {
      // Looked up meanwhile, so that yours follows the original without a wait.
      const mine = what === 'original' ? null : this.takeWith(index, own)
      mine?.catch(() => {})
      if (what === 'original' || what === 'both') {
        this.set({ hearing: 'original' })
        this.noteMuted()
        if (!(await this.playWords(words.cue, run))) return
        if (mine) await wait(250)
      }
      const view = await mine
      if (run !== this.run || what === 'original') return
      const at = view && wordsInTake(view, own)
      if (!at) {
        if (what !== 'both') app().toast(view ? 'These words were not heard in your recording.' : 'There is no recording of these words yet. Practice them, or the whole line, first.', 'info')
        return
      }
      await this.playMine(view, at.from - 0.05, at.to + 0.06, run, what === 'corrected')
    } catch (e) { if (run === this.run) app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }

  /** Where these words can be heard: a take still in memory, and saved recordings that are newer than it. */
  private takesOf(range: WordRange): { kept?: TakeView; saved: TakeMeta[] } {
    const { take, history, cues, index } = this.s
    const cue = cues[index]
    if (!cue) return { saved: [] }
    const fits = (v: TakeView) => v.cue.id === cue.id && !v.result.problem && covers(v.part, range)
    if (take && fits(take)) return { kept: take, saved: [] }
    const text = this.wholeLine()?.text
    const kept = this.recent.find((r) => fits(r.view))?.view
    return { kept, saved: text ? takesWith(history, cue, text, range).filter((t) => !kept || t.createdAt > kept.createdAt + 5000) : [] }
  }
  canHearYours(range: WordRange): boolean {
    const { kept, saved } = this.takesOf(range)
    return !!kept || saved.length > 0
  }
  /** The take to find these words in: the one on screen, else the newest recording that contains them. */
  private async takeWith(index: number, range: WordRange): Promise<TakeView | null> {
    const { kept, saved } = this.takesOf(range)
    // An unreadable file should not hide the takes before it.
    for (const t of saved.slice(0, 3)) {
      const view = this.reopened.get(t.id) ?? await this.reopen(t, index).catch((e: unknown) => { console.error('Could not open a saved take', e); return null })
      if (view && !view.result.problem) return view
    }
    return kept ?? null
  }
  /** Grades a saved recording again, only to learn where each kana is in it. */
  private async reopen(meta: TakeMeta, index: number): Promise<TakeView | null> {
    const res = await fetch(meta.audioUrl!)
    if (!res.ok) throw new Error(`The recording could not be read (${res.status}).`)
    const recording = decodeWav(await res.arrayBuffer())
    const ref = await this.referenceFor(index)
    const line = ref && (meta.part ? sliceLine(ref.line, meta.part) : ref.line)
    if (!line) return null
    const rate = meta.rate ?? 1
    const takeOffset = meta.mode === 'karaoke' && meta.offset !== undefined ? meta.offset - settings().latencyMs / 1000 : undefined
    const result = await this.grade({ line, track: ref.track }, recording, rate, takeOffset)
    const view: TakeView = { cue: line.cue, line, result, recording, offset: meta.offset ?? 0, rate, mode: meta.mode, createdAt: meta.createdAt, part: meta.part }
    this.reopened.set(meta.id, view)
    if (this.reopened.size > 12) this.reopened.delete(this.reopened.keys().next().value!)
    return view
  }
  /** The original of a few words. From the sound file it is exact to the millisecond; at another speed the player has to do it. */
  private async playWords(cue: Cue, run: number, share = 1): Promise<boolean> {
    if (this.rate() !== 1) return this.playRange(cue.start, cue.end, run, share)
    const bit = await engine.loadSamples(this.s.item!.analysisUrl, cue.start, cue.end)
    if (run !== this.run) return false
    this.loudness(share)
    return this.playSamples(bit, 16000, 0, bit.length / 16000, loudest(bit), run, { original: true, clock: (sec) => cue.start + sec })
  }

  // ───────── the clock the stage follows ─────────
  playhead(): number | null {
    const { phase, cues, index } = this.s
    if (this.takeClock && this.ctx) {
      const { startedAt, from, at } = this.takeClock
      return at(from + Math.max(0, this.ctx.currentTime - startedAt))
    }
    if (phase === 'recording' && this.shadow) {
      const s = this.shadow
      if (s.zero === null) return s.start
      return s.start + (s.lastT + (performance.now() - s.lastAt) / 1000 - s.zero) * s.rate
    }
    if (phase === 'ready' || phase === 'scoring') return null
    if (phase === 'loop' && this.pause) return this.pause.from + ((performance.now() - this.pause.at) / 1000) * this.rate()
    if (phase === 'loop' && !this.s.playing) return null
    const t = this.media.currentTime
    if (this.s.phase === 'result' && !this.s.playing) return null
    if (settings().mode === 'karaoke' || phase === 'loop') return t
    const cue = cues[index]
    // Standing still before or after the line, there is no progress to show.
    if (!cue || (!this.s.playing && (t < cue.start + 0.08 || t > cue.end))) return null
    return t
  }
  /** The media time that belongs to a moment of a recording. */
  private headIn(view: TakeView, sec: number): number {
    const spoken = view.cue.start + (sec - view.offset) * view.rate
    if (this.s.timing === 'raw' && this.s.take === view) return spoken
    return takeToLine(view.line.timings, view.result.morae, view.rate)?.(sec) ?? spoken
  }
  /** true while pixels change without a state change */
  animating(): boolean {
    const { playing, phase, analysis } = this.s
    return playing || !!this.takeClock || phase === 'recording' || phase === 'karaoke' || phase === 'loop' || phase === 'countin' || analysis.status === 'running' || performance.now() - this.revealAt < 1600
  }
  waitingForVoice() { return this.s.phase === 'recording' && this.shadow?.heard === false }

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
    const target = this.targetHz(line)
    if (target) return semitones(hz, target)
    if (settings().songMode && line?.centreHz) {
      let st = 12 * Math.log2(hz / line.centreHz)
      const mid = (line.range.lo + line.range.hi) / 2
      while (st - mid > 6) st -= 12
      while (st - mid < -6) st += 12
      return st
    }
    return 12 * Math.log2(hz / this.voiceCentre()) - (line ? this.judge?.offset(line.cue.id) ?? 0 : 0)
  }
  /** What the live feedback says about the kana of a line that has no grade yet. */
  liveMarks(cueId: string): (LiveMark | undefined)[] | undefined {
    const { phase } = this.s
    // After a loop its last round stays on the stage.
    const shown = phase === 'karaoke' || phase === 'finishing' || phase === 'loop' || (phase === 'idle' && settings().mode === 'loop')
    // The loop may be judged only for its speed or the weak spots.
    if (!settings().liveFeedback || this.s.graph === 'hidden') return undefined
    return shown ? this.judge?.marks(cueId) : undefined
  }
  /** Judges the kana just said. The line before still counts, for a learner who is a little behind. */
  private judgeLive(now: number) {
    const { judge } = this
    if (!judge) return
    const { strictness } = settings()
    const songMode = settings().songMode && !this.emulating()
    let news = false
    let height: number | undefined
    const { phase, index, karaokeFrom } = this.s
    const lines = phase === 'loop' ? [this.s.line] : index > karaokeFrom ? [this.cachedLine(index - 1), this.cachedLine(index)] : [this.cachedLine(index)]
    for (const line of lines) {
      if (!line?.settled || !line.voiced || !line.kana.length) continue
      news = judge.update({ id: line.cue.id, points: line.points, timings: line.timings },
        { frames: this.live, now, centreHz: this.voiceCentre(), known: this.voiceHz > 0 || this.heard.length > 60 },
        { strictness, songCentreHz: songMode ? line.centreHz || undefined : undefined }) || news
      const target = this.targetHz(line)
      if (target && judge.marks(line.cue.id)?.some((m) => m?.final)) height = semitones(this.voiceCentre(), target) + judge.offset(line.cue.id)
    }
    if (news && phase !== 'loop') this.set({ tally: { ...judge.tally, height } })
  }
  /** Draws the learner's pitch while the original plays. Nothing is recorded, so nothing can count. */
  private listenIn(f: LivePitchFrame) {
    const { phase, playing, take, hearing } = this.s
    const looping = phase === 'loop'
    const original = playing || (!!this.takeClock && hearing !== 'yours' && hearing !== 'corrected' && hearing !== 'first')
    if (!looping && (this.options.plain || !settings().livePitch || !original || take || (phase !== 'idle' && phase !== 'listen'))) return
    const head = this.playhead()
    if (head === null) return
    const rate = this.takeClock ? 1 : this.rate()
    const now = performance.now() / 1000
    const t = head - (now - (f.at ?? now) + settings().latencyMs / 1000) * rate
    const last = this.live[this.live.length - 1]
    if (last && t <= last.t) {
      if (last.t - t < 0.15) return
      this.nextRound() // the original jumped back
    }
    if (!looping) this.judge = null
    this.trail.push({ ...f, t })
    const voiced = f.hz > 0 && f.confidence > 0.4 && f.rmsDb > -58
    this.live.push({ t, hz: voiced ? f.hz : 0, loud: f.rmsDb > Math.max(this.noiseDb + 10, -50) })
    for (const g of revive(this.trail)) if (g.rmsDb > -58) this.live[this.trail.lastIndexOf(g)].hz = g.hz
    if (voiced) this.noteVoice(f.hz)
    if (this.live.length > 4000) { this.live.splice(0, 1000); this.trail.splice(0, 1000) }
    if (looping && this.live.length % 4 === 0) this.judgeLive(t)
  }
  /** The voice so far steps back behind the one that comes now. */
  private nextRound() {
    const { line } = this.s
    this.ghost = line && this.live.length ? { cueId: line.cue.id, points: this.live.map((p) => ({ t: p.t, st: p.hz > 0 ? this.liveSt(p.hz, line) : null })) } : null
    this.live = []
    this.trail = []
    if (line) this.judge?.again(line.cue.id)
  }
  private clearLive() {
    this.live = []
    this.trail = []
    this.ghost = null
    this.judge = null
    this.tallies = null
    if (this.s.weak || this.s.compare) this.set({ weak: null, compare: null })
  }
  private noteVoice(hz: number) {
    this.heard.push(hz)
    if (this.heard.length > 400) this.heard.shift()
  }
  private rememberVoice() {
    // A voice that is being put on says nothing about the usual one.
    if (this.heard.length < 30 || (this.voiceHz && this.emulating())) return
    this.voiceHz = this.voiceCentre()
    rememberLearnerHz(this.voiceHz)
  }

  // ───────── metronome ─────────
  /** The beats of a line; none while the metronome is off. */
  beats(line: LineData | null): Beat[] {
    const { metronome, metronomeBeat } = settings()
    if (!metronome || !line?.kana.length) return []
    let kinds = this.beatCache.get(line.timings)
    if (!kinds) this.beatCache.set(line.timings, (kinds = {}))
    return (kinds[metronomeBeat] ??= beatsOf(line.timings, metronomeBeat))
  }
  /** Sends out the ticks of the next moment. They follow the media clock, so they stay right at any speed and after a jump. */
  private keepTime() {
    const { phase, playing, hearing, index, loop } = this.s
    const { metronome, metronomeSound, metronomeVolume } = settings()
    const speaking = phase === 'recording' && !!this.shadow && this.shadow.zero !== null
    const head = metronome && metronomeSound && metronomeVolume > 0 && hearing !== 'yours' && (playing || this.takeClock || speaking) ? this.playhead() : null
    if (head === null) { this.ticked = null; return }
    const ctx = this.audio()
    // The players' clock says what is heard now; a sound from the audio context is heard this much later than asked for.
    const delay = this.takeClock ? 0 : ctx.outputLatency || 0
    const rate = this.takeClock ? 1 : speaking ? this.shadow!.rate : this.rate()
    const before = this.ticked
    const jumped = !before || head < before.head - 0.05 || head > before.head + 0.6 * rate
    // Starting right on a kana, its beat still belongs to it.
    const after = jumped ? head - 0.02 : before.until
    const until = Math.max(after, head + (0.08 + delay) * rate)
    this.ticked = { head, until }
    const goesOn = phase === 'karaoke' || (phase === 'idle' && !loop && !this.takeClock)
    const beats = goesOn ? [...this.beats(this.cachedLine(index)), ...this.beats(this.cachedLine(index + 1))] : this.beats(this.s.line)
    for (const b of beatsBetween(beats, after, until)) {
      playTick(ctx, ctx.destination, Math.max(ctx.currentTime, ctx.currentTime + (b.t - head) / rate - delay), b.first, metronomeVolume)
    }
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
  /** How fast the original plays. */
  private rate(): number {
    const { playbackRate } = settings()
    return this.pace === null ? playbackRate : Math.min(this.pace, playbackRate)
  }
  /** Brings everything that plays the original to the volume from the settings. */
  private loudness(share = this.share) {
    const { volume, muted } = settings()
    this.share = share
    this.media.volume = clamp(volume * share, 0, 1)
    this.media.muted = muted
    this.guide?.gain.setTargetAtTime(muted ? 0 : clamp(volume * share, 0, 1), this.guide.context.currentTime, 0.01)
    if (!muted && volume > 0) this.toldMuted = false
  }
  /** Practice goes on without sound, but silence where the original should be needs a reason. */
  private noteMuted() {
    const { volume, muted } = settings()
    if (this.toldMuted || (!muted && volume > 0)) return
    this.toldMuted = true
    app().toast('The original is muted. Turn the volume up to hear it.', 'info')
  }
  private async play(share = 1) {
    this.loudness(share)
    this.media.playbackRate = this.rate()
    try { await this.media.play() } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      throw e
    }
  }
  /** Plays part of the media; false if something else took over meanwhile. */
  private async playRange(start: number, end: number, run: number, share = 1): Promise<boolean> {
    this.media.pause()
    await this.seek(Math.max(0, start))
    if (run !== this.run) return false
    await this.play(share)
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
    const { cues, index, playing, phase, loop, pick } = this.s
    if (!playing || !cues.length || (phase !== 'idle' && phase !== 'karaoke')) return
    const t = this.media.currentTime
    const cue = cues[index]
    const line = loop && pick && phase === 'idle' ? this.wholeLine() : null
    const words = line && sliceLine(line, pick!)?.cue
    if (words) {
      if (t >= words.end + 0.02 || t < words.start - 0.3) this.media.currentTime = words.start
      return
    }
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
    this.pause = null
    this.wrap = 'none'
    this.endPace()
    this.skipCountdown = null
    for (const m of this.recordingOn) this.micIdle = Promise.allSettled([this.micIdle, m.stopRecording()])
    this.recordingOn.clear()
    this.showWhole()
    this.set({ hearing: null, countIn: 0, advancing: false, rounds: null, graph: null, check: null, comparing: false, ...(FLOW.includes(this.s.phase) ? { phase: 'idle' as const } : {}) })
    return this.run
  }

  /** Settings are open on top: what plays waits, and what is being recorded or looped ends. A take that is over still gets its grade. */
  hold() {
    const { phase, playing } = this.s
    if (phase === 'scoring' || phase === 'finishing') return
    this.held = playing && phase === 'idle' && !this.takeClock
    this.cancel()
  }
  release() {
    if (this.held && !this.disposed) this.play().catch((e) => app().fail(e))
    this.held = false
  }

  /** The stage goes back from the practised words to the line they are from. */
  private showWhole() {
    if (!this.words) return
    const line = this.wholeLine()
    this.words = null
    this.set({ line })
    if (!line) void this.ensureLine(this.s.index)
  }
  private rest(): null {
    this.showWhole()
    this.pause = null
    this.endPace()
    this.set({ phase: 'idle', rounds: null, graph: null, check: null })
    return null
  }

  togglePlay() {
    const { phase, playing } = this.s
    if (phase === 'karaoke') return void this.finishKaraoke()
    if (phase === 'loop') return this.stopLoop()
    if (FLOW.includes(phase)) return void this.cancel()
    if (playing || this.takeClock) return void this.cancel()
    this.cancel()
    if (phase === 'result' || phase === 'summary') this.set({ phase: 'idle', take: null })
    if (this.media.ended) this.media.currentTime = 0
    this.play().catch((e) => app().fail(e))
  }

  async select(index: number, play = false) {
    const { cues, playing, phase } = this.s
    const cue = cues[index]
    if (!cue) return
    const run = this.cancel()
    this.set({ phase: 'idle', take: null })
    this.clearLive()
    this.setIndex(index, true)
    await this.seek(Math.max(0, cue.start - 0.02))
    if (run !== this.run) return
    // A loop goes on with the line that was chosen.
    if (phase === 'loop') this.startLoop().catch((e: unknown) => { this.cancel(); app().fail(e) })
    else if (play || playing) await this.play().catch((e) => app().fail(e))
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
  setMode(mode: PracticeMode) {
    this.cancel()
    this.clearLive()
    this.set({ take: null, phase: 'idle' })
    void app().set({ mode })
  }
  toggleLoop() { this.set({ loop: !this.s.loop }) }

  // ───────── microphone ─────────
  async openMic(): Promise<MicSession | null> {
    if (this.s.mic.session?.ended?.()) this.dropMic()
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
        this.listenIn(f)
      })
      this.set({ mic: { status: 'open', session, label: session.label } })
      return session
    } catch (e) {
      this.set({ mic: { status: 'problem', problem: micProblem(e), session: null } })
      if (FLOW.includes(this.s.phase)) app().toast(MIC_HELP[micProblem(e)], 'error')
      return null
    }
  }
  /** A microphone that was unplugged or went silent for good is opened anew the next time. */
  private dropMic() {
    const { session } = this.s.mic
    const { second } = this
    this.second = null
    this.set({ mic: { status: 'closed', session: null } })
    for (const m of [session, second]) if (m) { this.recordingOn.delete(m); m.close().catch(() => {}) }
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
    if (phase === 'loop') {
      if (this.wrap === 'none') return this.stopLoop()
      // Enough of it: on to the recording that shows what it did.
      this.wrap = 'now'
      this.media.pause()
      this.stopTake()
      return
    }
    if (phase === 'countin') return void this.cancel()
    if (phase === 'ready') { this.skipCountdown?.(); return }
    if (phase === 'scoring' || phase === 'finishing') return
    // Picked words are always practised on their own: there is nothing to speak along with.
    // The review says a word or a line once, whatever the studio was left in.
    const mode = this.options.plain ? 'shadow' : settings().mode
    const go = this.options.cold ? this.startCold() : mode === 'loop' ? this.startLoop() : mode === 'karaoke' && !this.s.pick ? this.startKaraoke() : this.startShadow()
    go.catch((e: unknown) => {
      this.cancel()
      app().fail(e)
    })
  }
  private stopShadow: (() => void) | null = null
  private skipListen: (() => void) | null = null
  private skipCountdown: (() => void) | null = null

  /** Practises the current line, or just the picked words of it. */
  async startShadow() {
    const run = this.cancel()
    const { index, pick, take: before, cues } = this.s
    // Another try is by ear again; a line that was looked at beforehand stays in sight.
    if (!pick && before?.byEar) this.forget(cues[index]?.id)
    const view = await this.takeOnce(run)
    if (!view) return
    this.showTake(view)
    this.checkWords(view)
    void this.maybeAdvance(view, run)
  }

  /** The line from memory: nothing is heard before it, and the grade is all that is left of it. */
  private async startCold() {
    const run = this.cancel()
    const view = await this.takeOnce(run, true)
    if (view) this.showTake(view)
  }

  /** Plays the original, records the learner and grades it; null when it was stopped or there was nothing to record.
   *  `check`: one of the two takes around a loop, which are made alike and not saved. */
  private async takeOnce(run: number, check = false): Promise<TakeView | null> {
    const { index, pick } = this.s
    const part = pick ?? undefined
    const { cold } = this.options
    const listens = cold ? 0 : check ? 1 : settings().repeatOriginal
    const rate = settings().playbackRate
    const whole = this.wholeLine()
    if (part) this.words = whole && sliceLine(whole, part)
    this.set({ take: null, mora: null, phase: cold ? 'ready' : 'listen', ...(this.words ? { line: this.words } : {}) })
    this.clearLive()
    const session = await this.openMic()
    if (run !== this.run) return null
    if (!session) return this.rest()
    const reference = this.referenceFor(index).then((r) => {
      if (!r || !part) return r
      const line = sliceLine(r.line, part)
      if (line && run === this.run) { this.words = line; this.set({ line }) }
      return line && { line, track: r.track }
    })
    reference.catch(() => {})
    // Where the words are is known only once the line has been analysed.
    const cue = part ? (await reference)?.line.cue : this.s.cues[index]
    if (run !== this.run) return null
    if (!cue) return this.rest()

    let skipped = false
    if (listens > 0) this.noteMuted()
    this.skipListen = () => { skipped = true; this.media.pause(); this.stopTake() }
    for (let i = 0; i < listens && !skipped; i++) {
      const played = part ? await this.playWords(cue, run) : await this.playRange(cue.start - PAD, cue.end + PAD, run)
      if (run !== this.run) return null
      if (!played && !skipped) { this.skipListen = null; return this.rest() }
      if (i < listens - 1 && !skipped) await wait(350)
    }
    this.skipListen = null
    const ref = await reference
    if (run !== this.run) return null
    if (!ref) return this.rest()
    if (ref.line.voiced === false) {
      this.rest()
      app().toast(part ? 'No voice was found in these words of the original, so there is nothing to compare with. Try picking a neighboring word too.' : 'No voice was found in this line of the original, so there is nothing to compare with.', 'info')
      return null
    }

    const { countdown, countdownSec } = settings()
    // In the review it would give the word away.
    const backing = settings().backing && !this.options.plain && !check
    this.clearLive()
    if (backing) await this.seek(Math.max(0, cue.start - PAD))
    if (run !== this.run) return null
    this.set({ phase: 'ready', countIn: countdown ? clamp(Math.round(countdownSec), 1, 10) : 0 })
    if (countdown) await this.countDown(run)
    if (run !== this.run) return null
    // After a countdown the line starts by itself on the next beat, in silence so that no beep gets into the recording.
    if (!countdown) {
      await this.tick(BEEP.go, 0.09)
      await wait(140)
    }
    await this.micIdle
    if (run !== this.run) return null

    const onsetRef = ref.line.points.find((p) => p.st !== null)?.t ?? cue.start
    const lineSec = (cue.end - cue.start) / rate
    const longestPause = longestGap(ref.line.points) / rate
    const shadow: NonNullable<typeof this.shadow> = { zero: countdown || backing ? 0 : null, heard: false, lastT: 0, lastAt: performance.now(), start: cue.start, rate }
    this.shadow = shadow
    this.heard = []
    const frames: LivePitchFrame[] = []
    const isVoice = (f: LivePitchFrame) => f.hz > 0 && f.confidence > 0.4 && f.rmsDb > Math.max(this.noiseDb + 6, -58)
    // Whoever speaks along with a sound is heard later by the delay of speakers and microphone.
    const lag = backing ? settings().latencyMs / 1000 : 0
    const place = (f: LivePitchFrame) => ({ t: cue.start + (f.t - lag - shadow.zero!) * rate, hz: isVoice(f) ? f.hz : 0 })
    let onset = 0
    let quietSince: number | null = null
    let finish!: () => void
    const finished = new Promise<void>((r) => { finish = r })
    this.stopShadow = finish
    const off = session.onFrame((f) => {
      if (f.t < 0 || run !== this.run) return
      frames.push(f)
      shadow.lastT = f.t
      shadow.lastAt = performance.now()
      const voiced = isVoice(f)
      const late = revive(frames)
      if (!shadow.heard) {
        let row = 0
        while (row < frames.length && isVoice(frames[frames.length - 1 - row])) row++
        if (row >= 4) {
          shadow.heard = true
          onset = frames[frames.length - row].t
          shadow.zero ??= onset - (onsetRef - cue.start) / rate
          // Everything so far, now that it is known where it belongs
          this.live = frames.map(place)
          for (const g of frames.slice(-row)) this.noteVoice(g.hz)
          this.redraw()
        } else if (shadow.zero !== null) this.live.push(place(f))
      } else {
        for (const g of late) this.live[frames.lastIndexOf(g)] = place(g)
        this.live.push(place(f))
        if (voiced) this.noteVoice(f.hz)
      }
      if (!shadow.heard) {
        // With the line running, a while after its end is long enough to wait.
        if (f.t > (countdown || backing ? Math.max(3, lineSec + 2) : lineSec + 6)) finish()
        return
      }
      const spoken = f.t - onset
      if (f.rmsDb < Math.max(this.noiseDb + 7, -54) && !voiced) quietSince ??= f.t
      else quietSince = null
      if (backing && !this.media.paused) return // a pause of the learner is not the end while the original goes on
      if (isFinished({ spoken, quiet: quietSince === null ? 0 : f.t - quietSince, lineSec, longestPause, words: !!part })) finish()
    })
    this.recordingOn.add(session)
    try {
      const early = await session.startRecording({ early: true, beeps: [BEEP.go, BEEP.count] }).catch((e: unknown) => { this.dropMic(); throw e })
      if (run !== this.run) return null
      if (countdown || backing) {
        // The line starts now, also when the voice was a little ahead of it.
        shadow.zero = early
        this.live = frames.map(place)
      }
      this.set({ phase: 'recording' })
      if (backing) {
        this.noteMuted()
        shadow.zero = await this.playBehind(cue, session, rate, run)
        if (run !== this.run) return null
        this.live = frames.map(place)
      }
      const watchdog = (async () => {
        while (run === this.run && this.s.phase === 'recording') {
          await wait(250)
          if (run === this.run && this.s.phase === 'recording' && performance.now() - shadow.lastAt > 2500) { this.dropMic(); throw new Error(MIC_GONE) }
        }
      })()
      await Promise.race([finished, watchdog])
      if (run !== this.run) return null
      this.recordingOn.delete(session)
      this.media.pause()
      this.set({ phase: 'scoring' })
      const recording = await session.stopRecording()
      if (run !== this.run) return null
      const view = await this.score(ref, recording, { frames, rate, mode: 'shadow', part, playedAt: backing ? shadow.zero ?? undefined : undefined, unsaved: check })
      if (run !== this.run) return null
      this.shadow = null
      return view
    } finally {
      off()
      this.loudness(1)
      if (this.stopShadow === finish) this.stopShadow = null
    }
  }

  /** Plays the original softly while the learner is recorded. Returns where the line starts in the recording. */
  private async playBehind(cue: Cue, session: MicSession, rate: number, run: number): Promise<number> {
    const from = this.media.currentTime
    await this.play(settings().guideVolume)
    // The player needs a moment to get going; only then its clock says something.
    for (let i = 0; i < 60 && run === this.run && this.media.currentTime <= from; i++) await wait(8)
    const zero = Math.max(0, session.recordingTime?.() ?? 0) - (this.media.currentTime - cue.start) / rate
    void (async () => {
      while (run === this.run && !this.media.paused && this.media.currentTime < cue.end + PAD) await wait(12)
      if (run === this.run) this.media.pause()
    })()
    return zero
  }

  private async grade(ref: { line: LineData; track: PitchTrack }, take: Recording, rate: number, takeOffset?: number, playedAt?: number): Promise<TakeResult> {
    const { cue, text } = ref.line
    const { strictness, latencyMs } = settings()
    const emulate = this.emulating() ? { shift: this.shiftFor(ref.line) } : undefined
    const songMode = settings().songMode && !emulate
    const referenceSamples = await this.samplesOf(cue)
    return engine.scoreTake({
      reference: ref.track, start: cue.start, end: cue.end, take, takeOffset, playedAt, rate,
      line: text ?? undefined, words: cue.words, referenceSamples, emulate, settings: { strictness, songMode, latencyMs },
    })
  }
  private async score(ref: { line: LineData; track: PitchTrack }, recording: Recording, o: { frames: LivePitchFrame[]; rate: number; mode: 'shadow' | 'karaoke'; takeOffset?: number; playedAt?: number; part?: WordRange; unsaved?: boolean }): Promise<TakeView> {
    const { cue } = ref.line
    const s = settings()
    // The octave to aim for follows from the learner's usual height, so the very first take has to be measured before it is graded:
    // otherwise the same take would be told off in the other direction the next time.
    const first = !this.voiceHz && this.emulating() && this.heard.length >= 30
    if (first) this.voiceHz = this.voiceCentre()
    const result = await this.grade(ref, recording, o.rate, o.takeOffset, o.playedAt)
    if (first) this.voiceHz = 0
    const offset = o.takeOffset !== undefined ? o.takeOffset + s.latencyMs / 1000 : findTakeOffset(o.frames, result.yours, o.rate, recording.durationSec)
    const view: TakeView = { cue, line: ref.line, result, recording, offset, rate: o.rate, mode: o.mode, createdAt: Date.now(), part: o.part, byEar: !o.part && this.hidden(cue), alone: o.mode === 'shadow' && o.playedAt === undefined && !result.voice ? { strictness: s.strictness, song: s.songMode } : undefined }
    if (!result.problem) this.rememberVoice()
    if (!result.problem && !o.unsaved) {
      const entry: { view: TakeView; id?: string } = { view }
      this.recent = [entry, ...this.recent].slice(0, 12)
      const meta: Omit<TakeMeta, 'id' | 'audioUrl' | 'createdAt'> = {
        mediaId: this.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, mode: o.mode, part: o.part, rate: o.rate, offset,
        total: result.total, grade: result.grade, parts: result.parts, readings: lineReadings(cue),
        morae: savedMorae(ref.line, result, o.rate), span: spanOfTake(result), voice: result.voice, alone: view.alone,
      }
      window.yokuyo.takes.save(meta, s.saveTakes ? engine.encodeWav(recording) : null).then((saved) => { entry.id = saved.id }).catch((e: unknown) => app().toast(`Your grade is here, but it could not be saved. ${message(e)}`, 'error'))
      if (!o.part) this.set({ best: new Map(this.s.best).set(cue.id, Math.max(this.s.best.get(cue.id) ?? 0, result.total)) })
    }
    return view
  }

  showTake(view: TakeView) {
    this.revealAt = performance.now()
    // The stage draws the take's own line; the words around it stay there to be picked.
    const line = view.part ? this.wholeLine() : view.line
    this.words = null
    // Nothing was said yet when nothing was heard, so the line stays a secret.
    if (!view.result.problem) this.reveal(view.cue.id)
    this.set({ take: view, phase: 'result', mora: null, line, version: this.s.version + 1 })
  }
  /** Asks Whisper what was said, after the grade is on screen and without any effect on it. */
  private checkWords(view: TakeView) {
    const text = view.line.text
    // A word of one or two kana is too short for Whisper to get right.
    if (!settings().checkWords || !app().whisper?.active || view.result.problem || !text || text.morae.length < 3) return
    const put = (h: Heard) => this.set({ heard: new Map([...this.s.heard].slice(-60)).set(view, h) })
    put({ state: 'listening' })
    this.listening = this.listening.then(async () => {
      // Closed, or other subtitles meanwhile
      if (this.disposed || !this.s.heard.has(view)) return
      const said = await window.yokuyo.whisper.hear(engine.encodeWav(this.wordsOnly(view)))
      const words = said ? await this.textFor(said) : null
      const readings = words ? await otherReadings(words, (w) => engine.searchWords({ text: w, limit: 12 })).catch(() => undefined) : undefined
      const heard = compareHeard(text, said, words, readings)
      if (this.s.heard.has(view)) put(heard)
    }).catch((e: unknown) => { console.error('Whisper could not listen to a take', e); if (this.s.heard.has(view)) put({ state: 'failed' }) })
  }
  /** Speaking along, the recording also has the end of the line before and the start of the next. */
  private wordsOnly({ recording, offset, rate, cue, mode }: TakeView): Recording {
    if (mode !== 'karaoke') return recording
    const { samples, sampleRate } = recording
    const part = samples.slice(Math.max(0, Math.round((offset - 0.25) * sampleRate)), Math.max(0, Math.round((offset + (cue.end - cue.start) / rate + 0.6) * sampleRate)))
    return { samples: part, sampleRate, durationSec: part.length / sampleRate, peak: loudest(part) }
  }
  private async maybeAdvance(view: TakeView, run: number) {
    const { index, cues } = this.s
    // After a line said by ear there is something to read first.
    if (view.part || view.byEar || !settings().autoAdvance || view.result.problem || !'SAB'.includes(view.result.grade) || index >= cues.length - 1) return
    this.set({ advancing: true })
    await wait(3000)
    if (run !== this.run || this.disposed) return
    this.nextAndPractise()
  }
  async nextAndPractise() {
    const { index, cues } = this.s
    if (index >= cues.length - 1) return
    const going = this.select(index + 1)
    const { run } = this
    await going
    // Pressed again, or something else was started meanwhile
    if (run === this.run) this.main()
  }

  // ───────── loop ─────────
  /** Loops the line that was opened as soon as it can be drawn. Returns what gives up waiting. */
  loopWhenReady(): () => void {
    this.setMode('loop')
    const off = this.store.subscribe(({ line, cues }) => {
      if (!line?.cue || !cues.length) return
      off()
      this.startLoop().catch((e: unknown) => { this.cancel(); app().fail(e) })
    })
    return off
  }
  /** In a playlist each line has its rounds, and nobody is there to record a comparison or to choose weak spots. */
  loopSettings(): Settings {
    const { rounds } = this.options
    return rounds ? { ...settings(), loopUntil: 'times', loopTimes: rounds(), loopCheck: false, loopWeak: false } : settings()
  }
  /** Plays the line, or the picked words, again and again, and draws the learner's voice over it. Nothing is graded or saved.
   *  Says how it ended: after its last round, because the line can't be played, or because it was stopped. With the number of rounds. */
  async startLoop(): Promise<['done' | 'gone' | 'stopped', number]> {
    const run = this.cancel()
    const { index, pick } = this.s
    const whole = this.wholeLine()
    if (pick) this.words = whole && sliceLine(whole, pick)
    this.clearLive()
    this.heard = []
    this.looped = null
    this.set({ take: null, mora: null, phase: 'loop', rounds: null, ...(this.words ? { line: this.words } : {}) })
    this.noteMuted()
    // Without a microphone there is still something to listen to.
    const [, reference] = await Promise.all([this.openMic(), pick ? this.referenceFor(index) : this.ensureLine(index).then(() => null)])
    if (run !== this.run) return ['stopped', 0]
    if (pick) {
      this.words = reference && sliceLine(reference.line, pick)
      if (!this.words) { this.rest(); return ['gone', 0] }
      this.set({ line: this.words })
    }
    const cue = this.words?.cue ?? this.s.cues[index]
    if (!cue) { this.rest(); return ['gone', 0] }
    const { liveFeedback, loopRamp, loopWeak, loopCheck } = this.loopSettings()
    let before: TakeView | null = null
    if (loopCheck && this.s.mic.session) {
      this.set({ check: 'before' })
      before = await this.takeOnce(run, true)
      if (!before) return ['stopped', 0]
      if (before.result.problem) {
        app().toast('Your voice was not heard before the loop, so there will be nothing to compare.', 'info')
        before = null
      }
      this.live = []
      this.set({ check: null, phase: 'loop', countIn: 0 })
      if (before) { this.wrap = 'wanted'; this.set({ comparing: true }) }
    }
    this.judge = liveFeedback || loopRamp || loopWeak ? new LiveJudge() : null
    const text = whole?.text
    this.tallies = { cueId: cue.id, first: (pick && text && pickMorae(text, pick)?.from) || 0, list: [] }
    if (loopRamp) this.pace = slowStart(settings().playbackRate)
    const began = performance.now()
    const sec = () => (performance.now() - began) / 1000
    for (let round = 1; ; round++) {
      const at = { round, sec: sec() }
      const share = settings().loopFade ? fadeShare(this.loopSettings(), at) : 1
      this.set({ rounds: { ...at, share, rate: this.rate() }, graph: blindRound(this.loopSettings(), round) ? 'hidden' : null })
      if (round > 1) this.nextRound()
      const played = pick ? await this.playWords(cue, run, share) : await this.playRange(cue.start - PAD, cue.end + PAD, run, share)
      if (run !== this.run) return ['stopped', 0]
      if (!played && !this.wrapping()) { this.rest(); return ['gone', round - 1] }
      if (round === ENOUGH) this.rememberLoop(this.s.cues[index], whole?.text, pick)
      const last = this.wrapping() || loopOver(this.loopSettings(), { round, sec: sec() })
      this.pause = { from: pick ? cue.end : cue.end + PAD, at: performance.now() }
      const { sec: silence, showAt } = pauseAfter(this.loopSettings(), round, last)
      const since = performance.now()
      const until = since + 1000 * silence
      while (performance.now() < until && run === this.run && !this.wrapping()) {
        await wait(Math.min(20, until - performance.now()))
        if (this.s.graph === 'hidden' && showAt !== null && performance.now() - since >= showAt * 1000 && run === this.run) this.set({ graph: 'shown' })
      }
      if (run !== this.run) return ['stopped', 0]
      this.pause = null
      const marks = this.judge?.marks(cue.id)
      if (marks) addMarks(this.tallies.list, marks)
      if (this.pace !== null) this.pace = nextRate(this.pace, settings().playbackRate, this.s.mic.session ? !!marks && matches(marks) : null, round)
      if (!last && !this.wrapping()) continue
      if (before) { await this.afterLoop(run, before, round); return ['done', round] }
      this.rest()
      this.findWeak()
      if (!this.options.rounds) app().toast(round === 1 ? 'Played once' : `Done: ${round} rounds`, 'good')
      return ['done', round]
    }
  }

  /** For the Review page: a line that was looped is said again on another day. */
  private rememberLoop(cue: Cue | undefined, text: LineText | null | undefined, pick: WordRange | null) {
    if (!settings().loopNextDay || !cue?.text.trim()) return
    if (pick && (!text || (pickMorae(text, pick)?.count ?? 0) < SHORTEST)) return
    const part = pick && text ? { part: { range: pick, text: pickText(text, pick) } } : {}
    this.looped = keepLooped({ mediaId: this.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, ...part })
  }
  private wrapping(): boolean { return this.wrap === 'now' }
  /** The line once more, in the same way as before the loop. */
  private async afterLoop(run: number, before: TakeView, rounds: number) {
    const { tallies } = this
    this.wrap = 'none'
    this.endPace()
    this.live = []
    this.ghost = null
    this.set({ rounds: null, graph: null, check: 'after', comparing: false })
    const after = await this.takeOnce(run, true)
    if (!after) return
    this.showTake(after)
    const measure = measureOf(after)
    if (measure) void this.looped?.then((id) => id && keepGraph(id, measure))
    this.set({ check: null, compare: after.result.problem ? null : { before, after, rounds } })
    this.tallies = tallies
    this.findWeak()
  }
  /** The recording from before the loop, and right after it the one that followed. */
  async hearCompare() {
    const { compare } = this.s
    if (!compare) return
    const run = this.cancel()
    try {
      for (const [view, hearing] of [[compare.before, 'first'], [compare.after, 'yours']] as const) {
        this.set({ hearing })
        const { samples, sampleRate, peak, durationSec } = view.recording
        const from = Math.min(view.offset, ...view.result.morae.map((m) => m.takeStart ?? Infinity)) - 0.15
        const to = Math.min(durationSec, Math.max(view.offset + (view.cue.end - view.cue.start) / view.rate + 0.3, ...view.result.morae.map((m) => (m.takeEnd ?? 0) + 0.3)))
        if (!(await this.playSamples(samples, sampleRate, from, to, peak, run, { clock: (sec) => this.headIn(view, sec) }))) return
        await wait(300)
        if (run !== this.run) return
      }
    } catch (e) { if (run === this.run) app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }
  private endPace() {
    if (this.pace !== null) {
      this.pace = null
      this.media.playbackRate = this.rate()
    }
    if (this.s.phase === 'loop') this.loudness(1)
  }
  stopLoop() {
    this.cancel()
    this.findWeak()
  }
  private findWeak() {
    const { tallies } = this
    const line = this.wholeLine()
    // By ear, the words would give the line away.
    if (!tallies || !this.loopSettings().loopWeak || !line?.text || line.cue.id !== tallies.cueId || this.hidden(line.cue)) return
    if (tallies.list.some((t) => t.seen >= 3)) this.set({ weak: { cueId: tallies.cueId, spots: weakSpots(line.text, tallies.list, tallies.first) } })
  }
  dropWeak() { this.set({ weak: null }) }
  /** Goes on with one of the weak spots. */
  loopWords(range: WordRange) {
    this.pickWords(range)
    this.startLoop().catch((e: unknown) => { this.cancel(); app().fail(e) })
  }

  // ───────── speak along ─────────
  private stopKaraoke = false
  finishKaraoke() { this.stopKaraoke = true }

  async startKaraoke() {
    const run = this.cancel()
    const { index: from, cues } = this.s
    const rate = settings().playbackRate
    if (settings().hideText) this.forget()
    this.set({ take: null, mora: null, phase: 'countin', countIn: 3, karaoke: new Map(), karaokeFrom: from, tally: null })
    this.judge = settings().liveFeedback ? new LiveJudge() : null
    let looked = 0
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
    let soundAt = performance.now()
    const offs = slots.map((slot) => slot.session.onFrame((f) => {
      soundAt = performance.now()
      if (slot.state !== 'on' || f.t < 0 || run !== this.run) return
      slot.frames.push(f)
      const at = (g: LivePitchFrame) => slot.mediaAt + (g.t - lag) * rate
      for (const g of revive(slot.frames)) {
        const p = g.rmsDb > -58 && this.live.findLast((q) => q.t <= at(g))
        if (p && p.t === at(g)) p.hz = g.hz
      }
      const t = at(f)
      if (this.live.length && t <= this.live[this.live.length - 1].t) return
      const voiced = f.hz > 0 && f.confidence > 0.4 && f.rmsDb > -58
      this.live.push({ t, hz: voiced ? f.hz : 0, loud: f.rmsDb > Math.max(this.noiseDb + 10, -50) })
      if (voiced) this.noteVoice(f.hz)
      if (this.live.length > 4000) this.live.splice(0, 1000)
      if (++looked % 4 === 0) this.judgeLive(t)
    }))
    let scoring: Promise<unknown> = Promise.resolve()
    let next = from
    const begin = async (slot: Slot, i: number) => {
      slot.state = 'starting'
      slot.index = i
      slot.frames = []
      this.recordingOn.add(slot.session)
      await slot.session.startRecording().catch((e: unknown) => { this.dropMic(); throw e })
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
      let endedAt: number | null = null
      for (;;) {
        if (run !== this.run) return
        if (failure) throw failure
        if (performance.now() - soundAt > 2500) { this.dropMic(); throw new Error(MIC_GONE) }
        // The clock runs on past the end of the media, for a learner who is still saying the last line.
        if (this.media.ended) endedAt ??= performance.now()
        const t = this.media.currentTime + (endedAt === null ? 0 : ((performance.now() - endedAt) / 1000) * rate)
        const over = this.stopKaraoke || (this.media.paused && !this.media.ended)
        for (const slot of slots) {
          if (slot.state !== 'on') continue
          const cue = cues[slot.index]
          const goesOn = keepRecording({
            t, end: cue.end, next: cues[slot.index + 1]?.start, afterNext: cues[slot.index + 2]?.start, sessions: slots.length, rate,
            frames: slot.frames, mediaAt: slot.mediaAt, latencySec: lag, noiseDb: this.noiseDb,
          })
          // Stopped on the way: only a line that was (nearly) over can be graded.
          if (!goesOn || (over && t > (this.cachedLine(slot.index)?.timings.at(-1)?.end ?? cue.end) - 0.3)) guard(end(slot))
          else if (over) { this.recordingOn.delete(slot.session); slot.state = 'stopping'; guard(slot.session.stopRecording().then(() => { slot.state = 'free' })) }
        }
        if (!over && endedAt === null && next < cues.length && t >= cues[next].start - LEAD * rate) {
          const free = slots.find((x) => x.state === 'free')
          if (t > cues[next].start + 0.4 * (cues[next].end - cues[next].start)) next++ // too late for this one
          else if (free) guard(begin(free, next++))
        }
        if (this.s.index >= warmed) for (warmed = this.s.index + 1, next = Math.max(next, 0); warmed < this.s.index + 4; warmed++) void this.ensureLine(warmed)
        const idle = slots.every((x) => x.state === 'free')
        if (idle && (over || endedAt !== null || (next >= cues.length && t > cues[cues.length - 1].end + 0.5))) break
        await wait(15)
      }
      this.media.pause()
      this.set({ phase: 'finishing' })
      await scoring
      if (run !== this.run) return
      this.reveal(...this.s.karaoke.keys())
      this.set({ phase: this.s.karaoke.size ? 'summary' : 'idle' })
      // Only now, so that the computer has nothing else to do while the microphone is on.
      for (const view of this.s.karaoke.values()) this.checkWords(view)
      if (!this.s.karaoke.size) app().toast('Stopped before a whole line was finished, so there is no grade yet.', 'info')
    } finally {
      offs.forEach((f) => f())
      this.loudness(1)
      if (run === this.run) this.judge = null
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
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.guide = this.ctx.createGain()
      const { volume, muted } = settings()
      this.guide.gain.value = muted ? 0 : clamp(volume, 0, 1)
      this.guide.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }
  /** One beat a second from countIn down to zero. Ends early when skipped or cancelled. */
  private async countDown(run: number) {
    let skipped = false
    const skip = new Promise<void>((r) => { this.skipCountdown = () => { skipped = true; r() } })
    for (let n = this.s.countIn; n > 0 && !skipped && run === this.run; n--) {
      this.set({ countIn: n })
      void this.tick(BEEP.count, 0.07)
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
    const { source } = this
    this.source = null
    source?.stop()
  }
  private playSamples(samples: Float32Array, sampleRate: number, from: number, to: number, peak: number, run: number, o: { original?: boolean; clock?: (sec: number) => number } = {}): Promise<boolean> {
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
    src.connect(gain).connect(o.original ? this.guide! : ctx.destination)
    src.start(at, a, len)
    if (o.clock) this.takeClock = { startedAt: at, from: a, at: o.clock }
    return new Promise((resolve) => {
      const source = {
        // A sound cut off in the middle clicks, so it fades within a few milliseconds.
        stop: () => {
          src.onended = null
          const now = ctx.currentTime
          gain.gain.cancelAndHoldAtTime(now)
          gain.gain.linearRampToValueAtTime(0, now + 0.012)
          try { src.stop(now + 0.015) } catch { /* already over */ }
          resolve(false)
        },
      }
      this.source = source
      src.onended = () => {
        if (this.source === source) { this.source = null; this.takeClock = null; this.redraw() }
        resolve(run === this.run)
      }
      this.redraw()
    })
  }

  async hear(what: Hear): Promise<void> {
    const { take, cues, index, phase, pick } = this.s
    if (FLOW.includes(phase)) return
    if (pick && !(take?.part && sameRange(take.part, pick))) return this.hearWords(what)
    const cue = take?.cue ?? cues[index]
    if (!cue) return
    const run = this.cancel()
    try {
      if (what === 'original' || what === 'both') {
        this.set({ hearing: 'original' })
        this.noteMuted()
        if (!(take?.part ? await this.playWords(cue, run) : await this.playRange(cue.start - PAD, cue.end + PAD, run))) return
      }
      if (what !== 'original') {
        if (!take) return
        if (what === 'both') await wait(250)
        if (run !== this.run) return
        const len = (cue.end - cue.start) / take.rate
        const { durationSec } = take.recording
        // Slow speakers are still talking when the original would long be over.
        const to = take.result.problem ? durationSec : Math.max(take.offset + len + 0.6, ...take.result.morae.map((m) => (m.takeEnd ?? 0) + 0.3))
        const from = take.result.problem ? 0 : Math.min(take.offset, ...take.result.morae.map((m) => m.takeStart ?? Infinity)) - 0.15
        await this.playMine(take, from, to, run, what === 'corrected')
      }
    } catch (e) { if (run === this.run) app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }

  /** The learner's recording, and after it (or only) the same with the pitch corrected. */
  private async playMine(view: TakeView, from: number, to: number, run: number, onlyCorrected: boolean) {
    const clock = (sec: number) => this.headIn(view, sec)
    const wanted = onlyCorrected || settings().correctPitch
    const better = wanted ? this.corrected(view) : null
    better?.catch(() => {})
    if (!onlyCorrected) {
      this.set({ hearing: 'yours' })
      const { samples, sampleRate, peak } = view.recording
      if (!(await this.playSamples(samples, sampleRate, from, to, peak, run, { clock })) || !better) return
      await wait(250)
    }
    const fixed = await better
    if (run !== this.run) return
    if (!fixed) {
      if (onlyCorrected) app().toast('There is too little voice in this recording to correct its pitch.', 'info')
      return
    }
    this.set({ hearing: 'corrected' })
    // At the level of the real take, so that only the pitch differs.
    await this.playSamples(fixed.samples, fixed.sampleRate, from, to, view.recording.peak, run, { clock })
  }
  private readonly fixed = new WeakMap<TakeView, Promise<Recording | null>>()
  private corrected(view: TakeView): Promise<Recording | null> {
    let p = this.fixed.get(view)
    if (!p) {
      const { result, line, recording, rate, cue } = view
      const places: [number, number][] = []
      for (const m of result.morae) {
        const t = line.timings[m.index]
        if (!t || m.takeStart === undefined || m.takeEnd === undefined) continue
        for (const [x, y] of [[m.takeStart, t.start - cue.start], [m.takeEnd, t.end - cue.start]]) {
          const last = places[places.length - 1]
          if (!last || (x > last[0] && y >= last[1])) places.push([x, y])
        }
      }
      p = result.problem ? Promise.resolve(null) : engine.correctPitch(recording, result.original, places, rate, result.voice?.targetHz)
      this.fixed.set(view, p)
      p.catch(() => this.fixed.delete(view))
    }
    return p
  }

  /** The first kept recording of what this take is about, when it is an earlier one. */
  firstTake(view: TakeView): TakeMeta | null {
    // That one was said right after the original, and this one from memory.
    if (this.options.cold) return null
    const same = this.s.history.filter((t) => t.audioUrl && t.cueId === view.cue.id && t.cueText === view.cue.text && sameRange(t.part, view.part) && t.createdAt < view.createdAt - 1000)
    return same[same.length - 1] ?? null
  }
  /** The first take, and right after it this one. */
  async hearThenNow(first: TakeMeta, view: TakeView) {
    const run = this.cancel()
    try {
      const before = await loadTake(first)
      if (run !== this.run) return
      this.set({ hearing: 'first' })
      if (!(await this.playSamples(before.samples, before.sampleRate, before.from, before.to, before.peak, run))) return
      await wait(300)
      if (run !== this.run) return
      this.set({ hearing: 'yours' })
      const len = (view.cue.end - view.cue.start) / view.rate
      const { samples, sampleRate, peak } = view.recording
      await this.playSamples(samples, sampleRate, view.offset - 0.15, view.offset + len + 0.6, peak, run, { clock: (sec) => this.headIn(view, sec) })
    } catch (e) { if (run === this.run) app().fail(e) } finally {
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
      this.set({ hearing: 'original' })
      if (!(await this.playSamples(bit, 16000, 0, bit.length / 16000, loudest(bit), run, { original: true }))) return
      if (take) {
        await wait(180)
        if (run !== this.run) return
        this.set({ hearing: 'yours' })
        const at = moraInTake(take, i)
        if (at) await this.playSamples(take.recording.samples, take.recording.sampleRate, at.from - pad, at.to + pad, take.recording.peak, run)
      }
    } catch (e) { if (run === this.run) app().fail(e) } finally {
      if (run === this.run) this.set({ hearing: null })
    }
  }
  clearMora() { this.set({ mora: null }) }
  setTiming(timing: 'aligned' | 'raw') { this.set({ timing }); this.redraw() }

  // ───────── subtitles ─────────
  private keep(item: MediaItem) { app().putItem(item); this.useItem(item, true) }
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
  async removeTrack(id: string) {
    const label = this.s.item?.subtitles.find((t) => t.id === id)?.label ?? 'the subtitles'
    this.keep(await window.yokuyo.subtitles.remove(this.mediaId, id))
    app().toast(`Removed “${label}”`, 'info', { label: 'Undo', run: () => {
      window.yokuyo.subtitles.restore(this.mediaId, id).then((item) => (this.disposed ? app().putItem(item) : this.keep(item))).catch((e: unknown) => app().fail(e))
    } })
  }

  async findPhrases() {
    if (this.s.finding) return
    this.set({ finding: true })
    try { await this.cutAtPauses() } catch (e) { app().fail(e) } finally { this.set({ finding: false }) }
  }
  /** Cuts the lines in use into natural phrases. They go into subtitles of their own. */
  async phraseLines() {
    const track = this.s.item && pickTrack(this.s.item)
    if (!track) return
    const done = await rephrase(this.mediaId, track.id, false)
    if (!done) return app().toast('The subtitles changed meanwhile, so nothing was done.')
    if (this.disposed) return app().putItem(done.item)
    this.keep(done.item)
    await this.useTrack(done.trackId)
    app().toast(`${done.before.toLocaleString()} lines became ${done.after.toLocaleString()} phrases. The old lines are still under Subtitles.`, 'good')
  }
  private async cutAtPauses() {
    while (this.s.analysis.status === 'running' || this.s.analysis.status === 'loading') {
      await wait(200)
      if (this.disposed) return
    }
    if (!this.track) throw new Error('The sound could not be analyzed, so there are no pauses to cut at.')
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

  /** Changes go to a track of their own; the subtitles you brought stay as they were. `done` says what was changed, and offers to undo it. */
  async saveCues(cues: Cue[], at: number, trackId?: string, done?: string) {
    const item = this.s.item
    if (!item) return
    // The lines may be from before other subtitles arrived; those must not be overwritten.
    const track = trackId ? item.subtitles.find((s) => s.id === trackId) : pickTrack(item)
    const own = !!track && keepsEdits(track)
    const before = { cues: this.s.cues, at: this.s.cues[this.s.index]?.start ?? at, same: track?.id === pickTrack(item)?.id }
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
    // Lines of a track that isn't in use any more are not at hand to be put back.
    if (!done || !track || !before.same) return
    const after = this.s.cues
    const undo = async () => {
      if (this.disposed || this.s.cues !== after) return app().toast('The lines have changed since, so this can’t be undone anymore.')
      if (own) return this.saveCues(before.cues, before.at + 0.01, track.id)
      this.cancel()
      this.media.currentTime = before.at + 0.01
      await window.yokuyo.library.update(this.mediaId, { activeSubtitleId: track.id })
      this.keep(await window.yokuyo.subtitles.remove(this.mediaId, saved.trackId))
    }
    // Only the latest change can be undone, so the offer for the one before it goes.
    for (const t of app().toasts) if (t.text === this.lastEdit) app().dismissToast(t.id)
    this.lastEdit = done
    app().toast(done, 'good', { label: 'Undo', run: () => { undo().catch((e: unknown) => app().fail(e)) } })
  }

  // ───────── Anki ─────────
  /** A card for a line, or for a word in it from the pop-up dictionary. */
  async card({ word, cue, last, check }: { word?: AnkiWord; cue?: Cue; last?: boolean; check?: boolean } = {}) {
    const { take, cues, index } = this.s
    // A card is about the whole sentence, also when only a word of it was practised.
    const of = cue ?? (take && !take.part ? take.cue : cues[index])
    if (!of?.text.trim()) return app().toast('This line has no text yet, so there is nothing to make a card of.')
    const text = await this.textFor(of.text, of.said, lineReadings(of))
    const request: AnkiRequest = {
      mode: last ? 'update-last' : 'new', mediaId: this.mediaId, start: of.start, end: of.end, sentence: of.text.replace(/\n/g, ''),
      sentenceFurigana: text ? ankiFurigana(text) : undefined, translation: this.translationFor(of) || undefined, word,
    }
    await mine({ request, cues, index: cues.findIndex((c) => c.id === of.id), translationFor: (c) => this.translationFor(c) }, check)
  }
}

export function karaokeAverage(views: TakeView[]) {
  const good = views.filter((v) => !v.result.problem)
  const total = good.length ? good.reduce((a, v) => a + v.result.total, 0) / good.length : 0
  return { total, grade: gradeFor(total), graded: good.length }
}
