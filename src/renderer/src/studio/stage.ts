import type { CurvePoint, MoraVerdict, WordRange } from '@shared/types'
import { clamp, fitLine, lerp, lowerBound, median, moraHeights, percentile, spreadLabels, stRange, voicedRuns } from '@/lib/geometry'
import { isGreat } from '@/lib/format'
import { pickMorae } from '@/lib/wordgraph'
import { reducedMotion } from '@/lib/theme'
import { useApp } from '@/store/app'
import type { LineData, Phase, StudioController, TakeView } from './controller'

export interface Hit { index: number; x: number; y: number; w: number; h: number }
interface Palette { ground: string; text: string; muted: string; hair: string; ribbon: string; voice: string; gold: string; goldText: string; voiceText: string; picked: string }

const FAMILY = '"Zen Maru Gothic", sans-serif'
const REVEAL_STEP = 48
/** speech rate the scrolling stage is spaced for, morae per second */
const SCROLL_DENSITY = 7.2

/** One line at a time, also in Speak along: picked words are practised on their own there. */
const ALONE: Phase[] = ['listen', 'ready', 'recording', 'scoring', 'result', 'loop']

const curveShift = new WeakMap<TakeView, number>()
/** The grade's curves are centred on their own; this puts them back on the ribbon already on screen. */
function shiftFor(view: TakeView): number {
  let s = curveShift.get(view)
  if (s === undefined) {
    const a = view.line.points.flatMap((p) => (p.st === null ? [] : [p.st]))
    const b = view.result.original.flatMap((p) => (p.st === null ? [] : [p.st]))
    s = a.length && b.length ? median(a) - median(b) : 0
    curveShift.set(view, s)
  }
  return s
}
function voiceCurve(view: TakeView, timing: 'aligned' | 'raw'): CurvePoint[] {
  const shift = shiftFor(view)
  return (timing === 'aligned' ? view.result.yoursAligned : view.result.yours).map((p) => ({ t: p.t + view.cue.start, st: p.st === null ? null : p.st + shift }))
}

export class StageRenderer {
  hits: Hit[] = []
  /** horizontal pan of a line that is wider than the stage */
  pan = 0
  maxPan = 0
  private ctx: CanvasRenderingContext2D
  private colors!: Palette
  private w = 0
  private h = 0
  private range = { lo: -6, hi: 6 }
  private widths = new Map<string, number>()
  private panKey = ''
  private fontsFor = ''

  constructor(private canvas: HTMLCanvasElement, private c: StudioController) {
    this.ctx = canvas.getContext('2d')!
    this.readColors()
  }

  readColors() {
    const s = getComputedStyle(document.documentElement)
    const v = (n: string) => s.getPropertyValue(n).trim()
    this.colors = { ground: v('--stage'), text: v('--text'), muted: v('--muted'), hair: v('--hair'), ribbon: v('--original'), voice: v('--voice'), gold: v('--gold'), goldText: v('--gold-text'), voiceText: v('--voice-text'), picked: v('--original-text') }
  }
  resize(w: number, h: number) {
    const dpr = devicePixelRatio || 1
    this.w = w
    this.h = h
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  private kanaWidth(kana: string, px: number): number {
    let w = this.widths.get(kana)
    if (w === undefined) {
      this.ctx.font = `700 100px ${FAMILY}`
      w = this.ctx.measureText(kana).width / 100
      this.widths.set(kana, w)
    }
    return w * px
  }
  /** Room the kana need side by side, in widths of one full kana: きょ takes nearly two. */
  private ems(line: LineData): number {
    return line.kana.reduce((sum, k) => sum + this.kanaWidth(k, 1), 0)
  }
  /** Japanese glyphs come in many small font files; make sure the ones on this line are there. */
  private needFonts(text: string) {
    if (!text || text === this.fontsFor) return
    this.fontsFor = text
    void document.fonts.load(`700 24px ${FAMILY}`, text).then((f) => {
      if (f.length) { this.widths.clear(); this.draw() }
    })
  }

  draw() {
    const { ctx, w, h, colors } = this
    if (!w || !h) return
    ctx.globalAlpha = 1
    ctx.fillStyle = colors.ground
    ctx.fillRect(0, 0, w, h)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    this.hits = []
    const s = this.c.s
    const scrolling = useApp.getState().settings.mode === 'karaoke' && !ALONE.includes(s.phase)
    if (!s.cues.length) return this.staff(0, h)
    if (scrolling) this.drawScroll()
    else if (s.take ? s.take.line : s.line) this.drawLine((s.take ? s.take.line : s.line)!)
    else this.staff(0, h)
  }

  private staff(top: number, bottom: number) {
    const { ctx, w, colors } = this
    ctx.strokeStyle = colors.hair
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i < 3; i++) {
      const y = Math.round(lerp(top, bottom, (i + 0.5) / 3)) + 0.5
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
    }
    ctx.stroke()
  }

  /** Half the ribbon is about how far off you can be and still count as close. */
  private ribbonWidth(pxPerSt: number, font: number): number {
    const { strictness } = useApp.getState().settings
    return clamp(2 * lerp(1.15, 0.55, strictness) * pxPerSt, Math.max(12, font * 0.5), font * 1.05)
  }

  private drawLine(line: LineData) {
    const { w, h, c } = this
    const s = c.s
    const { cue } = line
    const take = s.take
    const yours = take && !take.result.problem ? voiceCurve(take, s.timing) : []
    const dur = Math.max(0.3, cue.end - cue.start)
    const tail = yours.length && s.timing === 'raw' ? Math.max(dur, (yours.findLast((p) => p.st !== null)?.t ?? 0) - cue.start) : dur
    const ems = this.ems(line)
    const maxFont = clamp(h * 0.125, 22, 48)
    const pad = Math.max(30, maxFont)
    const fit = fitLine(w, tail * 1.04, ems, maxFont, pad)
    const key = `${cue.id}/${Math.round(w)}`
    if (key !== this.panKey) { this.panKey = key; this.pan = 0 }
    this.maxPan = fit.contentWidth - w
    const head = c.playhead()
    if (fit.scrolls && head !== null && (s.playing || s.phase === 'recording' || s.hearing)) {
      this.pan = (head - cue.start) * fit.pxPerSec + pad - w * 0.4
    }
    this.pan = clamp(this.pan, 0, this.maxPan)
    const x = (t: number) => pad + (t - cue.start) * fit.pxPerSec - this.pan
    const range = yours.length ? stRange([line.points, yours]) : c.liveRange(line)
    this.range = range
    const top = fit.fontPx * 2.15 + 8
    const bottom = h - 46 - fit.fontPx * 0.4
    const y = (st: number) => clamp(lerp(bottom, top, (st - range.lo) / (range.hi - range.lo)), 8, h - 8)
    const ribbon = this.ribbonWidth((bottom - top) / (range.hi - range.lo), fit.fontPx)
    const bounds: [number, number] = [4 - this.pan, fit.contentWidth - this.pan - 4]
    if (s.pick && !take?.part && (s.phase === 'idle' || s.phase === 'result')) this.picked(line, s.pick, x, fit.fontPx, bounds)
    this.staff(top, bottom)
    this.needFonts(line.kana.join(''))
    const hidden = s.graph === 'hidden'
    if (!hidden) this.ribbon(line, x, y, ribbon, head)
    // The take from before the loop, pale behind the one that followed
    if (yours.length && s.compare?.after === take) this.voice(voiceCurve(s.compare!.before, s.timing), x, y, 0.35)
    if (yours.length) this.voice(yours, x, y)
    else if (!hidden) {
      const now = this.c.live[this.c.live.length - 1]?.t ?? -Infinity
      const { ghost } = this.c
      if (ghost?.cueId === cue.id && (s.playing || s.phase === 'loop')) this.voice(ghost.points.filter((p) => p.t > now + 0.12), x, y, 0.3)
      if (this.c.live.length) this.liveVoice(line, x, y, s.phase === 'recording' || s.phase === 'loop' || s.playing)
    }
    this.kana(line, x, y, fit.fontPx, ribbon, head, take, true, bounds)
    this.beats(line, x, head)
    if (head !== null) this.playhead(x(head), s.phase === 'recording' || !!take && (s.hearing === 'yours' || s.hearing === 'corrected'))
    if (fit.scrolls) this.edges()
  }

  private places(line: LineData, x: (t: number) => number, font: number, bounds?: [number, number]) {
    const widths = line.kana.map((m) => this.kanaWidth(m, font))
    return { widths, xs: spreadLabels(line.timings.map((t) => x((t.start + t.end) / 2)), widths, 1.5, bounds?.[0], bounds?.[1]) }
  }
  /** The picked words, as the same soft band the lyric and the graph use. */
  private picked(line: LineData, pick: WordRange, x: (t: number) => number, font: number, bounds: [number, number]) {
    const { ctx, colors, h } = this
    const own = line.text && pickMorae(line.text, pick)
    if (!own || !line.timings[own.from + own.count - 1]) return
    const last = own.from + own.count - 1
    const { widths, xs } = this.places(line, x, font, bounds)
    const from = Math.min(x(line.timings[own.from].start), xs[own.from] - widths[own.from] / 2) - 2
    const to = Math.max(x(line.timings[last].end), xs[last] + widths[last] / 2) + 2
    ctx.fillStyle = colors.ribbon
    ctx.globalAlpha = 0.16
    ctx.beginPath()
    ctx.roundRect(from, 6, to - from, h - 52, 8)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = colors.picked
    ctx.fillRect(from + 6, h - 49, Math.max(0, to - from - 12), 3)
  }

  private drawScroll() {
    const { w, h, c, ctx, colors } = this
    const s = c.s
    const now = c.playhead() ?? s.cues[s.index]?.start ?? 0
    const font = clamp(h * 0.115, 20, 42)
    const pps = font * 1.16 * SCROLL_DENSITY
    const headX = w * 0.3
    const x = (t: number) => headX + (t - now) * pps
    const from = now - headX / pps - 0.5
    const to = now + (w - headX) / pps + 0.5
    const visible: LineData[] = []
    for (let i = Math.max(0, s.index - 6); i < s.cues.length && s.cues[i].start < to; i++) {
      if (s.cues[i].end < from) continue
      const l = c.cachedLine(i)
      if (l) visible.push(l)
      else void c.ensureLine(i)
    }
    if (visible.length) {
      const lo = Math.min(...visible.map((l) => c.liveRange(l).lo))
      const hi = Math.max(...visible.map((l) => c.liveRange(l).hi))
      const k = s.playing ? 0.06 : 1
      this.range = { lo: lerp(this.range.lo, lo, k), hi: lerp(this.range.hi, hi, k) }
    }
    const { range } = this
    const top = font * 2.15 + 8
    const bottom = h - 46 - font * 0.4
    const y = (st: number) => clamp(lerp(bottom, top, (st - range.lo) / (range.hi - range.lo)), 8, h - 8)
    const ribbon = this.ribbonWidth((bottom - top) / (range.hi - range.lo), font)
    this.staff(top, bottom)
    this.needFonts(visible.map((l) => l.kana.join('')).join(''))
    for (const l of visible) this.ribbon(l, x, y, ribbon, now)
    if (c.live.length) for (const l of visible) this.liveVoice(l, x, y, s.phase === 'karaoke')
    for (const l of visible) {
      const ems = this.ems(l)
      const size = ems ? clamp(((l.cue.end - l.cue.start) * pps) / ems / 1.06, 14, font) : font
      this.kana(l, x, y, size, ribbon, now, s.karaoke.get(l.cue.id) ?? null, false)
      const done = s.karaoke.get(l.cue.id)
      if (done && !done.result.problem) {
        const great = isGreat(done.result.total)
        ctx.globalAlpha = 1
        ctx.font = `700 20px ${FAMILY}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = great ? colors.goldText : colors.text
        const label = String(Math.round(done.result.total))
        const at = Math.max(16, x(l.cue.start))
        if (at < x(l.cue.end)) {
          ctx.fillText(label, at, h - 11)
          ctx.font = `500 14px ${FAMILY}`
          ctx.fillStyle = colors.muted
          ctx.fillText(done.result.grade, at + 12 + label.length * 11, h - 11)
        }
      }
    }
    for (const l of visible) this.beats(l, x, now)
    this.playhead(headX, s.phase === 'karaoke')
    this.maxPan = 0
  }

  private trace(points: CurvePoint[], x: (t: number) => number, y: (st: number) => number, maxGap: number) {
    const { ctx, w } = this
    ctx.beginPath()
    for (const run of voicedRuns(points, maxGap)) {
      if (x(run[run.length - 1].t) < -40 || x(run[0].t) > w + 40) continue
      ctx.moveTo(x(run[0].t), y(run[0].st))
      if (run.length === 1) ctx.lineTo(x(run[0].t) + 0.1, y(run[0].st))
      for (let i = 1; i < run.length; i++) {
        const a = run[i - 1]
        const b = run[i]
        // Midpoint smoothing keeps the ribbon supple without moving it.
        ctx.quadraticCurveTo(x(a.t), y(a.st), (x(a.t) + x(b.t)) / 2, (y(a.st) + y(b.st)) / 2)
      }
      const e = run[run.length - 1]
      ctx.lineTo(x(e.t), y(e.st))
    }
  }

  private ribbon(line: LineData, x: (t: number) => number, y: (st: number) => number, width: number, head: number | null) {
    const { ctx, colors, w, h } = this
    if (!line.voiced) return
    ctx.strokeStyle = colors.ribbon
    // A hairline across the silent consonants keeps the sentence in one piece.
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 2
    ctx.beginPath()
    const runs = voicedRuns(line.points, 0.07)
    for (let i = 1; i < runs.length; i++) {
      const a = runs[i - 1][runs[i - 1].length - 1]
      const b = runs[i][0]
      if (b.t - a.t > 0.6) continue
      const [ax, ay, bx, by] = [x(a.t), y(a.st), x(b.t), y(b.st)]
      const len = Math.hypot(bx - ax, by - ay)
      if (len <= width) continue
      const k = width / 2 / len // from the edge of one cap to the edge of the next
      ctx.moveTo(lerp(ax, bx, k), lerp(ay, by, k))
      ctx.lineTo(lerp(bx, ax, k), lerp(by, ay, k))
    }
    ctx.stroke()
    const wide = () => { ctx.lineWidth = width; this.trace(line.points, x, y, 0.07); ctx.stroke() }
    if (head === null) { ctx.globalAlpha = 0.72; wide() } else {
      const px = clamp(x(head), 0, w)
      ctx.save()
      ctx.beginPath(); ctx.rect(px, 0, w - px, h); ctx.clip()
      ctx.globalAlpha = 0.42
      wide()
      ctx.restore()
      ctx.save()
      ctx.beginPath(); ctx.rect(0, 0, px, h); ctx.clip()
      ctx.globalAlpha = 0.82
      wide()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  private voice(points: CurvePoint[], x: (t: number) => number, y: (st: number) => number, alpha = 1) {
    const { ctx, colors, h } = this
    const width = clamp(h * 0.011, 3, 5)
    this.trace(points, x, y, 0.06)
    ctx.globalAlpha = alpha
    ctx.strokeStyle = colors.ground
    ctx.lineWidth = width + 3
    ctx.stroke()
    ctx.strokeStyle = colors.voice
    ctx.lineWidth = width
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  private liveVoice(line: LineData, x: (t: number) => number, y: (st: number) => number, tip: boolean) {
    const { ctx, colors, c } = this
    const from = lowerBound(c.live, line.cue.start - 0.4)
    const cue = line.cue
    const next = c.s.cues[c.s.cues.findIndex((q) => q.id === cue.id) + 1]
    const scroll = useApp.getState().settings.mode === 'karaoke' && !ALONE.includes(c.s.phase)
    const until = scroll ? Math.min(cue.end + 0.4, next ? next.start : Infinity) : Infinity
    const pts: CurvePoint[] = []
    for (let i = from; i < c.live.length && c.live[i].t < until; i++) {
      const p = c.live[i]
      pts.push({ t: p.t, st: p.hz > 0 ? c.liveSt(p.hz, line) : null })
    }
    if (!pts.length) return
    // Single-frame octave slips make the line look nervous; a three-point median removes them.
    const smooth = pts.map((p, i) => {
      const a = pts[i - 1]?.st
      const b = pts[i + 1]?.st
      return p.st !== null && a != null && b != null ? { t: p.t, st: median([a, p.st, b]) } : p
    })
    this.voice(smooth, x, y)
    const last = smooth[smooth.length - 1]
    if (tip && last.st !== null && last === smooth.findLast(() => true)) {
      ctx.fillStyle = colors.voice
      ctx.beginPath()
      ctx.arc(x(last.t), y(last.st), 6, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private kana(line: LineData, x: (t: number) => number, y: (st: number) => number, font: number, ribbon: number, head: number | null, take: TakeView | null, hits: boolean, bounds?: [number, number]) {
    const { ctx, colors, w } = this
    const morae = line.kana
    if (!morae.length) return
    const secret = this.c.hidden(line.cue)
    const { widths, xs } = this.places(line, x, font, bounds)
    const heights = line.voiced ? line.heights : moraHeights([], line.timings)
    const perSec = x(1) - x(0)
    const calm = reducedMotion()
    const since = performance.now() - this.c.revealAt
    const live = take ? undefined : this.c.liveMarks(line.cue.id)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    for (let i = 0; i < morae.length; i++) {
      const cx = xs[i]
      if (cx < -font * 2 || cx > w + font * 2) continue
      const mid = line.cue.start + (cx - x(line.cue.start)) / perSec
      const half = widths[i] / 2 / perSec
      const under: number[] = []
      for (let k = lowerBound(line.points, mid - half); k < line.points.length && line.points[k].t <= mid + half; k++) {
        const st = line.points[k].st
        if (st !== null) under.push(st)
      }
      // In a row, or their heights would give the melody away.
      const crest = hits && this.c.s.graph === 'hidden' ? (this.range.lo + this.range.hi) / 2 : under.length ? Math.max(percentile(under, 0.88), heights[i]) : heights[i]
      const base = y(crest) - ribbon / 2 - font * 0.24
      const shown = take && !take.result.problem && (calm || !hits || since > i * REVEAL_STEP)
      const mark = live?.[i]
      const verdict: MoraVerdict | null = shown ? take.result.morae[i]?.verdict ?? 'unscored' : mark ? (mark.verdict === 'on' ? 'great' : mark.verdict) : null
      const passed = head === null || head >= line.timings[i].start
      const lit = mark?.final && !shown ? performance.now() - mark.at : since - i * REVEAL_STEP
      const pop = verdict === 'great' && (hits || mark?.final) && !calm ? Math.max(0, 1 - Math.abs(lit - 110) / 110) : 0
      const size = font * (1 + pop * 0.16)
      ctx.font = `700 ${size}px ${FAMILY}`
      ctx.strokeStyle = colors.ground
      ctx.lineWidth = Math.max(4, font * 0.2)
      ctx.globalAlpha = 1
      if (!secret) ctx.strokeText(morae[i], cx, base)
      ctx.fillStyle = verdict === 'great' ? colors.goldText
        : verdict === 'high' || verdict === 'low' || verdict === 'early' || verdict === 'late' ? colors.voiceText
          : verdict === 'missed' || verdict === 'unscored' ? colors.muted
            : passed ? colors.text : colors.muted
      if (!secret) ctx.fillText(morae[i], cx, base)
      else {
        // By ear: a dot for each kana, which gives the rhythm away but not the words.
        ctx.beginPath()
        ctx.arc(cx, base - font * 0.3, clamp(size * 0.11, 3, 6), 0, Math.PI * 2)
        ctx.fill()
      }
      if (verdict && (shown || mark?.final)) this.mark(verdict, cx, base - font * 1.12, font)
      if (this.c.s.mora === i && hits) {
        ctx.strokeStyle = colors.text
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(cx - widths[i] / 2, base + font * 0.16)
        ctx.lineTo(cx + widths[i] / 2, base + font * 0.16)
        ctx.stroke()
      }
      if (hits && !secret) this.hits.push({ index: i, x: cx - Math.max(12, widths[i] / 2), y: base - font * 1.4, w: Math.max(24, widths[i]), h: font * 1.75 + ribbon })
    }
  }

  /** Shapes as well as colours: a dot for a match, a wedge pointing where your voice was. */
  private mark(v: MoraVerdict, x: number, y: number, font: number) {
    const { ctx, colors } = this
    const r = clamp(font * 0.15, 3, 6)
    ctx.globalAlpha = 1
    if (v === 'great') {
      ctx.fillStyle = colors.gold
      ctx.beginPath()
      ctx.arc(x, y, r * 0.8, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    if (v === 'missed') {
      ctx.strokeStyle = colors.muted
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x - r * 0.8, y - r * 0.8); ctx.lineTo(x + r * 0.8, y + r * 0.8)
      ctx.moveTo(x + r * 0.8, y - r * 0.8); ctx.lineTo(x - r * 0.8, y + r * 0.8)
      ctx.stroke()
      return
    }
    const angle = { high: 0, late: 1, low: 2, early: 3 }[v as 'high']
    if (angle === undefined) return
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((angle * Math.PI) / 2)
    ctx.fillStyle = colors.voice
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.lineTo(r * 1.1, r * 0.8)
    ctx.lineTo(-r * 1.1, r * 0.8)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  /** One dot per beat of the metronome, which swells as the line passes it. */
  private beats(line: LineData, x: (t: number) => number, head: number | null) {
    const { ctx, colors, w, h } = this
    const y = h - 50
    const perSec = x(1) - x(0)
    const calm = reducedMotion()
    for (const b of this.c.beats(line)) {
      const cx = x(b.t)
      if (cx < -12 || cx > w + 12) continue
      const passed = head !== null && head >= b.t
      const glow = passed && !calm ? Math.max(0, 1 - (head - b.t) / 0.2) : 0
      if (glow) {
        ctx.globalAlpha = 0.35 * glow
        ctx.fillStyle = colors.text
        ctx.beginPath()
        ctx.arc(cx, y, 4 + 9 * glow, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = passed ? 1 : 0.7
      ctx.fillStyle = passed ? colors.text : colors.muted
      ctx.beginPath()
      ctx.arc(cx, y, Math.min(b.first ? 4 : 3, perSec * 0.03) + 2 * glow, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  private playhead(x: number, recording: boolean) {
    const { ctx, colors, h, w } = this
    if (x < -2 || x > w + 2) return
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = recording ? colors.voice : colors.text
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  /** Lines wider than the stage fade at the side where there is more. */
  private edges() {
    const { ctx, w, h, colors } = this
    const width = 48
    const side = (x0: number, x1: number) => {
      const g = ctx.createLinearGradient(x0, 0, x1, 0)
      g.addColorStop(0, colors.ground)
      g.addColorStop(1, `color-mix(in srgb, ${colors.ground} 1%, transparent)`)
      ctx.fillStyle = g
      ctx.fillRect(Math.min(x0, x1), 0, width, h)
    }
    if (this.pan > 2) side(0, width)
    if (this.pan < this.maxPan - 2) side(w, w - width)
  }
}
