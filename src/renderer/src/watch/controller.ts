import { createStore } from 'zustand/vanilla'
import type { AnkiRequest, AnkiWord, Cue, DrawnLine, LineText, MediaItem, Settings, SignTrack, SpokenTimes } from '@shared/types'
import { engine } from '@/lib/engine'
import { hearLine, lineReadings, worthHearing } from '@/lib/readings'
import { message } from '@/lib/format'
import { clamp } from '@/lib/geometry'
import { mine } from '@/anki/mine'
import { ankiFurigana } from '@/lib/kana'
import { Drawn } from '@/lib/drawn'
import { cueAt, nextMove, stopAfter, textDuring } from '@/lib/lineTimes'
import { attach, whyNot } from '@/lib/player'
import { useApp } from '@/store/app'
import { pickTrack } from '@/studio/controller'
import { missingIn, missingNow } from '@/known/missing'
import { useKnownWords } from '@/known/marks'
import { stopsFor, wordsWith, type Hit } from '@/lib/knownStop'
import { Holds, playOf } from './play'
import { SignLayer, pickSigns } from './signs'
import { handTimed, Sound, SpokenLines } from './spoken'

export interface WatchState {
  item: MediaItem | null
  loadError: string | null
  mediaError: string | null
  cues: Cue[]
  cuesState: 'loading' | 'ready' | 'none'
  translations: Cue[]
  /** the subtitles that have signs or songs in a look of their own; null while that isn't known */
  signs: SignTrack[] | null
  /** lines that the file itself draws over the video */
  hidden: Set<string>
  /** the line that began last; -1 before the first */
  index: number
  /** it is on the screen */
  shown: boolean
  text: LineText | null
  /** when its words are said, if they light up */
  times: SpokenTimes | null
  /** the word that made the video stop after this line, until it goes on */
  stoppedFor: Hit | null
  playing: boolean
  /** it has played to its end and is still there */
  ended: boolean
  waiting: boolean
  /** a card is being made */
  sending: boolean
}
const settings = () => useApp.getState().settings
const app = () => useApp.getState()

/** Watching: no microphone, no pitch, nothing but the video and its lines. */
export class WatchController {
  readonly media = document.createElement('video')
  readonly store = createStore<WatchState>(() => ({
    item: null, loadError: null, mediaError: null, cues: [], cuesState: 'loading', translations: [], signs: null, hidden: new Set(), index: -1, shown: false, text: null, times: null, stoppedFor: null, playing: false, ended: false, waiting: false, sending: false,
  }))
  private disposed = false
  private detach = () => {}
  private cleanup: (() => void)[] = []
  private texts = new Map<string, Promise<LineText | null>>()
  readonly signs = new SignLayer(this.media)
  private drawn: DrawnLine[] = []
  private restOfTranslations: Cue[] = []
  private signsKey = ''
  private signsToken = 0
  private listed = ''
  private token = 0
  private spoken: SpokenLines | null = null
  private original: Sound | null = null
  private cueKey = ''
  private before = 0
  private stopped: string | null = null
  /** it stands still after a line by itself */
  private resting = false
  private savedPos = -1
  private started = false
  /** plays on once the pop-up dictionary is closed */
  private readonly holds = new Holds()
  private readonly parsed = new WeakMap<Cue, LineText>()

  constructor(readonly mediaId: string, private readonly startAt?: number) {
    this.media.preload = 'auto'
    this.media.playsInline = true
    this.media.preservesPitch = true
    this.media.className = 'media-el'
    this.media.crossOrigin = 'anonymous' // so that the colors of the signs can be matched to those of the video
    this.sound()
  }
  get s() { return this.store.getState() }
  private set(p: Partial<WatchState>) { if (!this.disposed) this.store.setState(p) }
  private sound() {
    const { volume, muted } = settings()
    this.media.volume = clamp(volume, 0, 1)
    this.media.muted = muted
  }

  async open() {
    this.listen()
    try {
      const item = await window.yokuyo.library.get(this.mediaId)
      if (this.disposed) return
      if (!item) return this.set({ loadError: 'This item is no longer in your library.' })
      this.set({ item })
      // Whoever saw the end starts again.
      const last = item.lastPositionSec ?? 0
      const at = this.startAt ?? (last > item.durationSec - 5 ? 0 : last)
      this.before = at
      this.start(item, at)
      this.cleanup.push(useApp.subscribe((now, old) => {
        const next = now.items.find((i) => i.id === this.mediaId)
        if (next && next !== old.items.find((i) => i.id === this.mediaId)) this.useItem(next)
        if (now.settings.playbackRate !== old.settings.playbackRate) this.media.playbackRate = now.settings.playbackRate
        if (['watchFurigana', 'showAccent', 'knownWords', 'hearReadings', 'watchSpoken', 'watchSpokenJellyfin'].some((k) => now.settings[k as keyof Settings] !== old.settings[k as keyof Settings])) {
          this.listenAgain()
          void this.read()
        }
        if (now.settings.watchSigns !== old.settings.watchSigns) void this.loadSigns()
        if (now.settings.volume !== old.settings.volume || now.settings.muted !== old.settings.muted) this.sound()
      }))
      window.yokuyo.library.update(this.mediaId, { lastOpenedAt: Date.now() }).then((i) => this.useItem(i), () => {})
      void this.loadCues()
      void this.loadSigns()
      this.play()
    } catch (e) { this.set({ loadError: message(e) }) }
  }
  private start(item: MediaItem, at: number) {
    this.detach()
    this.set({ mediaError: null })
    this.detach = attach(this.media, item.mediaUrl, { at, onFail: (text) => this.set({ mediaError: text }) })
    this.media.currentTime = at
    this.media.playbackRate = settings().playbackRate
  }
  dispose() {
    this.savePosition()
    this.report('stop')
    this.disposed = true
    this.signs.clear()
    this.cleanup.forEach((f) => f())
    this.media.pause()
    this.detach()
    this.media.removeAttribute('src')
    this.media.load()
    this.media.remove()
  }

  private listen() {
    const on = (type: string, f: () => void) => {
      this.media.addEventListener(type, f)
      this.cleanup.push(() => this.media.removeEventListener(type, f))
    }
    on('seeking', () => { this.goOn(); this.set({ ended: false }) })
    on('ended', () => this.set({ ended: true }))
    on('play', () => { this.goOn(); this.set({ playing: true, ended: false }); this.report(this.started ? 'progress' : 'start'); this.started = true })
    on('pause', () => { this.set({ playing: false }); this.savePosition(); this.report('progress') })
    on('waiting', () => this.set({ waiting: true }))
    on('playing', () => this.set({ waiting: false }))
    on('seeked', () => { this.set({ waiting: false }); this.look() })
    on('loadedmetadata', () => { this.media.playbackRate = settings().playbackRate })
    on('error', () => {
      const { item } = this.s
      if (!this.media.getAttribute('src') || !item || item.mediaUrl.includes('.m3u8')) return
      void whyNot(item.mediaUrl).then((text) => this.set({ mediaError: text ?? 'This video could not be played. It may have been moved, or it uses a format Yokuyo can’t read.' }))
      window.yokuyo.library.list().then((items) => { if (!this.disposed) useApp.setState({ items }) }, () => {})
    })
    const timer = setInterval(() => this.look(), 40)
    const saver = setInterval(() => { if (!this.media.paused) { this.savePosition(); this.report('progress') } }, 10_000)
    this.cleanup.push(() => { clearInterval(timer); clearInterval(saver) })
  }
  private report(event: 'start' | 'progress' | 'stop') {
    const { item } = this.s
    if (item?.source.type !== 'jellyfin' || (!this.started && event !== 'start')) return
    window.yokuyo.jellyfin.report(this.mediaId, { event, at: this.media.currentTime, paused: this.media.paused }).catch(() => {})
  }
  private savePosition() {
    const t = this.media.currentTime
    if (!this.s.item || !Number.isFinite(t) || !this.media.readyState || Math.abs(t - this.savedPos) < 0.5) return
    this.savedPos = t
    window.yokuyo.library.update(this.mediaId, { lastPositionSec: t }).catch(() => {})
  }

  private useItem(item: MediaItem) {
    const old = this.s.item
    this.set({ item })
    if (old?.watchOnly !== item.watchOnly) this.listenAgain()
    if (old && (old.mediaUrl !== item.mediaUrl || (old.missing && !item.missing))) this.start(item, this.media.currentTime)
    if (this.keyOf(item) !== this.cueKey) void this.loadCues()
    if (old && (old.subtitles !== item.subtitles || old.signsSubtitleId !== item.signsSubtitleId || old.translationSubtitleId !== item.translationSubtitleId || old.activeSubtitleId !== item.activeSubtitleId)) void this.loadSigns()
  }
  private keyOf(item: MediaItem): string {
    const t = pickTrack(item)
    const tr = item.subtitles.find((s) => s.id === item.translationSubtitleId)
    return `${t?.id}/${t?.offsetMs}/${tr?.id}/${tr?.offsetMs}`
  }
  private async loadCues() {
    const { item } = this.s
    if (!item) return
    const token = ++this.token
    this.cueKey = this.keyOf(item)
    const track = pickTrack(item)
    const tr = item.subtitles.find((s) => s.id === item.translationSubtitleId && s.id !== track?.id)
    const read = (id?: string) => (id ? window.yokuyo.subtitles.cues(this.mediaId, id) : Promise.resolve([]))
    try {
      const [cues, translations] = await Promise.all([read(track?.id), read(tr?.id).catch(() => [])])
      if (token !== this.token) return
      this.goOn()
      this.set({ cues, translations, cuesState: cues.length ? 'ready' : 'none', index: -1, shown: false, text: null, times: null })
      this.spoken = null
      this.sift()
      this.look()
    } catch (e) {
      if (token !== this.token) return
      this.set({ cuesState: 'none' })
      app().fail(e)
    }
  }

  // ───────── signs and songs ─────────
  /** Has the file draw them, and takes the same lines out of the subtitles. */
  private async loadSigns() {
    const { item } = this.s
    if (!item) return
    const token = ++this.signsToken
    const want = settings().watchSigns
    if (want === 'off' || item.kind !== 'video') {
      this.signsKey = this.listed = ''
      this.drawn = []
      this.signs.clear()
      this.set({ signs: null })
      return this.sift()
    }
    try {
      const tracks = item.subtitles.map((t) => t.id).join()
      if (tracks !== this.listed || !this.s.signs) {
        const signs = await window.yokuyo.signs.list(this.mediaId)
        if (token !== this.signsToken || this.disposed) return
        this.listed = tracks
        this.set({ signs })
      }
      const from = pickSigns(item, (this.s.signs ?? []).filter((t) => t.signs || want === 'all'))
      const offset = (item.subtitles.find((t) => t.id === from?.trackId)?.offsetMs ?? 0) / 1000
      const key = from ? `${from.trackId}/${want}` : ''
      if (key === this.signsKey) this.signs.move(offset)
      else if (from) {
        const signs = await window.yokuyo.signs.draw(this.mediaId, from.trackId, want)
        if (token !== this.signsToken || this.disposed) return
        await this.signs.show(signs, offset)
        if (token !== this.signsToken || this.disposed) return
        this.signsKey = key
        this.drawn = signs.lines
      } else {
        this.signsKey = ''
        this.drawn = []
        this.signs.clear()
      }
      this.sift(offset)
    } catch (e) {
      if (token !== this.signsToken || this.disposed) return
      // The words stay readable as subtitles.
      console.warn('The signs could not be drawn', e)
      this.signsKey = ''
      this.drawn = []
      this.signs.clear()
      this.sift()
    }
  }
  private offsetOfDrawn = 0
  private sift(offset = this.offsetOfDrawn) {
    this.offsetOfDrawn = offset
    const { cues, translations } = this.s
    const drawn = new Drawn(this.drawn, offset)
    this.restOfTranslations = this.drawn.length ? translations.flatMap((c) => { const text = drawn.rest(c); return text ? [text === c.text ? c : { ...c, text }] : [] }) : translations
    this.set({ hidden: new Set(this.drawn.length ? cues.filter((c) => !drawn.rest(c)).map((c) => c.id) : []) })
  }

  // ───────── lines ─────────
  /** Runs 25 times a second: which line it is, and whether to stop or to jump. */
  private look() {
    const { cues, index, shown } = this.s
    const t = this.media.currentTime
    if (cues.length && !this.media.paused && !this.media.seeking) {
      const move = nextMove(playOf(settings()), cues, t, this.before, this.stopped, settings().watchStop ? this.stops : undefined)
      if (move && 'pause' in move) {
        const cue = cues[move.pause]
        this.stopped = cue.id
        this.resting = move.pause === index
        this.media.pause()
        if (this.resting) { const [first] = this.stopWords(cue); if (first) this.set({ stoppedFor: first }) }
      } else if (move) this.media.currentTime = move.seek
    }
    if (Math.abs(t - this.before) > 1) this.stopped = null
    this.before = t
    // However exactly the video stops, the line that was just said stays.
    const i = this.resting ? index : cueAt(cues, t + 0.03)
    // A line stays until the breath after it is over, also while the video stands still there.
    const on = this.resting || i >= 0 && t < stopAfter(cues, i) + 0.1
    if (i !== index) {
      this.set({ index: i, shown: on, text: null, times: null })
      void this.read()
    } else if (on !== shown) this.set({ shown: on })
  }
  /** The words that make the video stop after a line, by the statuses they have at that moment. Empty when it plays on. */
  private stopWords(cue: Cue): Hit[] {
    const { knownWords, watchStop, watchStopLevels, watchStopWords } = settings()
    const { words } = useKnownWords.getState()
    const text = this.parsed.get(cue)
    if (!watchStop || !knownWords || !words || !text || !watchStopLevels.length || this.s.hidden.has(cue.id)) return []
    const hits = wordsWith(text, words, watchStopLevels, missingNow())
    return stopsFor(hits.length, watchStopWords) ? hits : []
  }
  private readonly stops = (cue: Cue): boolean => this.stopWords(cue).length > 0
  /** Lets go of the line it stopped after. */
  private goOn() { this.resting = false; if (this.s.stoppedFor) this.set({ stoppedFor: null }) }
  /** Takes the line apart, for the readings and the marks. Without them the text tools don't even have to be loaded. */
  private async read() {
    const { watchFurigana, showAccent, popupDictionary, knownWords, watchSpoken } = settings()
    if (!watchSpoken && this.s.times) this.set({ times: null })
    if (!watchFurigana && !showAccent && !knownWords && !watchSpoken && popupDictionary) return
    const { cues, index } = this.s
    const cue = cues[index]
    const next = cues[index + 1]
    void this.textOf(next)
    const show = async () => {
      const text = await this.textOf(cue)
      if (cue && text) { this.parsed.set(cue, text); if (settings().watchStop) void missingIn([text]) }
      if (this.s.cues[this.s.index] !== cue) return
      // Another reading can have another number of kana.
      this.set({ text, ...(text?.morae.length === this.s.times?.timings.length ? {} : { times: null }) })
      if (watchSpoken && cue && text) void this.time(cue, text)
    }
    await show()
    // Nearly always it was heard while the line before was on, so that nothing changes in front of the learner.
    if (await this.hear(cue)) await show()
    const changed = await this.hear(next)
    // What was heard once is saved, so the second time nothing has to come from the server for it.
    const needed = watchSpoken || (next && cues.slice(index + 1, index + 40).some((c) => c.start < next.end + 60 && worthHearing(c, false)))
    if (next && needed && this.s.cues[this.s.index] === cue) this.soundFor(watchSpoken ? 'times' : 'readings')?.ahead(next.end + 20)
    if (!watchSpoken && !changed) return
    const after = await this.textOf(next)
    if (!watchSpoken || !next || !after || this.s.cues[this.s.index] !== cue) return
    this.lines()?.of(next, after).catch(() => {})
  }
  /** The sound of the video, if it is here or may be read from the server for this. */
  private soundFor(what: 'readings' | 'times'): Sound | null {
    const { item } = this.s
    const { hearReadings, watchSpoken, watchSpokenJellyfin } = settings()
    if (!item || (item.watchOnly && !(what === 'readings' ? hearReadings : watchSpoken && watchSpokenJellyfin))) return null
    return (this.original ??= new Sound(item))
  }
  private lines(): SpokenLines | null {
    const { item } = this.s
    return item && (this.spoken ??= new SpokenLines(this.soundFor('times'), handTimed(pickTrack(item))))
  }
  private listenAgain() { this.spoken = this.original = null }
  /** Listens which readings are said, unless the video has gone on or its sound can't be had. */
  private async hear(cue?: Cue): Promise<boolean> {
    const { item, cues, index } = this.s
    const sound = this.soundFor('readings')
    if (!cue || !item || !sound || this.disposed || (cue !== cues[index] && cue !== cues[index + 1])) return false
    return hearLine(item, cue, undefined, () => sound.read(cue.start, cue.end)).catch((e: unknown) => { console.error('The line could not be listened to', e); return false })
  }
  /** Finds out when the words of this line are said. */
  private async time(cue: Cue, text: LineText) {
    const lines = this.lines()
    if (!lines) return
    const now = () => this.spoken === lines && this.s.text === text && this.s.cues[this.s.index] === cue
    // The sound of a video on a server can take a moment after a jump. Until it is there, a guess is better than nothing.
    const wait = setTimeout(() => void lines.soon(cue, text).then((times) => { if (!this.s.times && now()) this.set({ times }) }, () => {}), 250)
    const times = await lines.of(cue, text).catch(() => null)
    clearTimeout(wait)
    if (times && now()) this.set({ times })
  }
  textOf(cue?: Cue): Promise<LineText | null> {
    if (!cue?.text.trim()) return Promise.resolve(null)
    const readings = lineReadings(cue)
    const key = readings ? `${cue.text}\n${JSON.stringify(readings)}` : cue.text
    let p = this.texts.get(key)
    if (!p) {
      p = engine.analyzeText(cue.text.replace(/\s*\n\s*/g, ' '), false, readings).catch(() => null)
      this.texts.set(key, p)
      if (this.texts.size > 60) this.texts.delete(this.texts.keys().next().value!)
    }
    return p
  }
  translationFor(cue: Cue): string { return textDuring(this.s.translations, cue) }
  /** The same, without what the file draws over the video. */
  translationLeft(cue: Cue): string { return textDuring(this.restOfTranslations, cue) }

  // ───────── playing ─────────
  play() { this.holds.clear(); this.media.play().catch((e: Error) => { if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') app().fail(e) }) }
  toggle() { if (this.media.paused) this.play(); else { this.holds.clear(); this.media.pause() } }
  /** The video waits while somebody reads. */
  hold(who: string) { if (this.holds.add(who, !this.media.paused)) this.media.pause() }
  release(who: string) { if (this.holds.drop(who) && !this.disposed) this.play() }
  seek(t: number) {
    this.stopped = null
    this.before = t
    this.media.currentTime = clamp(t, 0, this.s.item?.durationSec || t)
    this.look()
  }
  /** To the start of a line, and on from there. */
  go(i: number) {
    const cue = this.s.cues[i]
    if (!cue) return
    this.seek(Math.max(0, cue.start - 0.05))
    this.play()
  }
  /** From the beginning. */
  again() { this.seek(0); this.play() }
  step(d: 1 | -1) {
    const { cues, index } = this.s
    const t = this.media.currentTime
    if (!cues.length) return this.seek(t + d * 5)
    // Back means the start of this line first, as in any player.
    if (d < 0 && index >= 0 && t > cues[index].start + 1) return this.go(index)
    this.go(clamp(index + d, 0, cues.length - 1))
  }
  replay() { this.go(Math.max(0, this.s.index)) }

  /** Moves all lines of the track. */
  async nudge(ms: number) {
    const track = this.s.item && pickTrack(this.s.item)
    if (track) app().putItem(await window.yokuyo.subtitles.setOffset(this.mediaId, track.id, track.offsetMs + ms))
  }
  /** The line nearest to this moment starts right here. */
  async startsNow() {
    const { cues } = this.s
    const t = this.media.currentTime
    const i = cueAt(cues, t)
    const near = [cues[i], cues[i + 1]].filter(Boolean).sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0]
    if (near) await this.nudge(Math.round((t - near.start) * 1000))
  }

  // ───────── elsewhere ─────────
  practice(loop = false) {
    const cue = this.s.cues[this.s.index]
    app().go({ name: 'studio', mediaId: this.mediaId, at: cue ? cue.start + 0.05 : this.media.currentTime, ...(loop && cue ? { loop } : {}) })
  }
  /** One card for the line, or for a word in it. */
  async card(o: { word?: AnkiWord; last?: boolean; cue?: Cue; check?: boolean } = {}) {
    const cue = o.cue ?? this.s.cues[this.s.index]
    if (!cue) return app().toast('There is no line to make a card of yet.')
    if (this.s.sending) return
    this.set({ sending: true })
    try {
      const text = await this.textOf(cue)
      const t = this.media.currentTime
      const request: AnkiRequest = {
        mode: o.last ? 'update-last' : 'new', mediaId: this.mediaId, start: cue.start, end: cue.end, sentence: cue.text.replace(/\n/g, ''), sentenceFurigana: text ? ankiFurigana(text) : undefined,
        translation: this.translationFor(cue) || undefined, word: o.word, ...(t >= cue.start && t <= cue.end + 0.5 ? { shotAt: t } : {}),
      }
      await mine({ request, cues: this.s.cues, index: this.s.cues.findIndex((x) => x.id === cue.id), translationFor: (x) => this.translationFor(x) }, o.check)
    } catch (e) { app().fail(e) } finally { this.set({ sending: false }) }
  }
}
