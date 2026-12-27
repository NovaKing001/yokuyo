import { describe, expect, it } from 'vitest'
import type { CurvePoint, LineText, MoraResult, TakeMeta, TakeResult } from '../../src/shared/types'
import { findTakeOffset, fitLine, longestGap, moraHeights, spreadLabels, stRange, voicedRuns } from '../../src/renderer/src/lib/geometry'
import { ankiFurigana, partMorae, splitMorae, writtenMorae } from '../../src/renderer/src/lib/kana'
import { findYoutubeUrl, preselectSubtitles, shortSubtitleList } from '../../src/renderer/src/lib/youtube'
import { clock, duration, message } from '../../src/renderer/src/lib/format'
import { covers, decodeWav, isFinished, sameRange, sliceLine, sliceText, takesWith, takeToLine, trimRange, wordsInTake } from '../../src/renderer/src/lib/words'
import { encodeWav } from '../../src/engine/core/wav'
import type { LineData } from '../../src/renderer/src/studio/controller'
import { byDay, daysBack, lineStats, streak, weakKana, weakPatterns } from '../../src/renderer/src/progress/stats'
import { mergeCues, splitCue, timeOfChar } from '../../src/renderer/src/studio/LineEditor'

const line = (tokens: [string, string, [string, string?][]][]): LineText => {
  const out: LineText = { text: tokens.map((t) => t[0]).join(''), tokens: [], morae: [] }
  tokens.forEach(([surface, reading, furi], tokenIndex) => {
    const m = splitMorae(reading)
    out.tokens.push({ surface, reading, furigana: furi.map(([text, ruby]) => ({ text, ruby })), pos: '', moraStart: out.morae.length, moraCount: m.length })
    out.morae.push(...m.map((kana) => ({ kana, tokenIndex })))
  })
  return out
}

describe('stage geometry', () => {
  it('keeps kana apart, in order, and leaves roomy ones alone', () => {
    expect(spreadLabels([10, 100, 200], [20, 20, 20])).toEqual([10, 100, 200])
    const xs = spreadLabels([50, 52, 53, 54, 200], [20, 20, 20, 20, 20], 2)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(22 - 1e-9)
    expect((xs[0] + xs[1] + xs[2] + xs[3]) / 4).toBeCloseTo((50 + 52 + 53 + 54) / 4)
    expect(xs[4]).toBe(200)
    const held = spreadLabels([5, 6, 7], [20, 20, 20], 0, 0, 200)
    expect(held).toEqual([10, 30, 50])
    expect(spreadLabels([195, 196, 197], [20, 20, 20], 0, 0, 200)).toEqual([150, 170, 190])
  })
  it('scrolls a dense line instead of shrinking the kana to nothing', () => {
    expect(fitLine(1400, 3, 18, 40, 40).scrolls).toBe(false)
    const dense = fitLine(700, 7, 90, 40, 40)
    expect(dense.scrolls).toBe(true)
    expect(dense.fontPx).toBeGreaterThanOrEqual(18)
    expect((dense.pxPerSec * 7) / 90).toBeGreaterThanOrEqual(18)
  })
  it('fills unvoiced kana from their neighbours', () => {
    const pts: CurvePoint[] = Array.from({ length: 30 }, (_, i) => ({ t: i / 10, st: i < 10 ? 0 : i < 20 ? null : 4 }))
    expect(moraHeights(pts, [{ start: 0, end: 0.9 }, { start: 1, end: 1.9 }, { start: 2, end: 2.9 }])).toEqual([0, 2, 4])
    expect(moraHeights([], [{ start: 0, end: 1 }])).toEqual([0])
  })
  it('bridges short gaps only', () => {
    const pts = [0, 0.02, 0.05, 0.4, 0.42].map((t) => ({ t, st: 1 }))
    expect(voicedRuns(pts).map((r) => r.length)).toEqual([3, 2])
  })
  it('measures the longest pause inside a line', () => {
    const pts = [null, 1, 1, null, null, null, 1, null, null].map((st, i) => ({ t: i, st }))
    expect(longestGap(pts)).toBe(4)
    expect(longestGap([])).toBe(0)
  })
  it('never shows less than an octave', () => {
    const r = stRange([Array.from({ length: 20 }, (_, i) => ({ t: i, st: i % 2 }))])
    expect(r.hi - r.lo).toBeCloseTo(12)
  })
  it('finds where the line starts inside a take', () => {
    const said = (t: number) => (t > 0.1 && t < 0.6) || (t > 0.75 && t < 1.4) || (t > 1.6 && t < 1.8)
    for (const [offset, rate] of [[0.83, 1], [0.4, 0.75], [-0.2, 1]]) {
      const yours = Array.from({ length: 200 }, (_, i) => ({ t: i / 100, st: said(i / 100) ? 1 : null }))
      const frames = Array.from({ length: 400 }, (_, i) => ({ t: i / 100, hz: said((i / 100 - offset) * rate) ? 150 : 0, confidence: 1, rmsDb: -20 }))
      expect(Math.abs(findTakeOffset(frames, yours, rate, 4) - offset)).toBeLessThan(0.04)
    }
  })
})

describe('kana', () => {
  it('splits morae', () => {
    expect(splitMorae('きょうはちょっとフォーク')).toEqual(['きょ', 'う', 'は', 'ちょ', 'っ', 'と', 'フォ', 'ー', 'ク'])
  })
  it('gives each furigana part its morae', () => {
    const l = line([['食べ', 'たべ', [['食', 'た'], ['べ']]], ['今日', 'きょう', [['今日', 'きょう']]]])
    expect(l.tokens.flatMap(partMorae).map((p) => [p.part.text, p.from, p.count])).toEqual([['食', 0, 1], ['べ', 1, 1], ['今日', 2, 2]])
  })
  it('shows particles the way they are written', () => {
    const l = line([['傘', 'かさ', [['傘', 'かさ']]], ['を', 'お', [['を']]], ['は', 'わ', [['は']]]])
    expect(writtenMorae(l)).toEqual(['か', 'さ', 'を', 'は'])
  })
  it('writes Anki furigana', () => {
    expect(ankiFurigana(line([['傘', 'かさ', [['傘', 'かさ']]], ['を', 'を', [['を']]], ['持っ', 'もっ', [['持', 'も'], ['っ']]]]))).toBe('傘[かさ]を 持[も]っ')
  })
})

describe('links and subtitles', () => {
  it('recognises YouTube links only', () => {
    for (const ok of ['https://www.youtube.com/watch?v=abc', 'youtu.be/abc', 'look: https://m.youtube.com/shorts/xyz', 'https://youtube.com/playlist?list=PL1', 'https://music.youtube.com/watch?v=a&list=b'])
      expect(findYoutubeUrl(ok), ok).toBeTruthy()
    for (const no of ['', 'おはよう', 'https://example.com/watch?v=abc', 'https://youtube.com.evil.test/watch?v=a', 'https://www.youtube.com/', 'https://youtu.be/'])
      expect(findYoutubeUrl(no), no).toBeNull()
  })
  it('prefers subtitles made by people', () => {
    const subs = [{ lang: 'ja', label: 'a', auto: true }, { lang: 'fr', label: 'f', auto: true }, { lang: 'ja', label: 'm', auto: false }, { lang: 'en-US', label: 'e', auto: true }]
    expect(preselectSubtitles(subs).map((s) => s.label)).toEqual(['m', 'e'])
    expect(shortSubtitleList(subs).map((s) => s.label)).toEqual(['m', 'a', 'e'])
  })
})

describe('text', () => {
  it('formats times and strips the IPC wrapper from errors', () => {
    expect([clock(0), clock(75), clock(3661), clock(NaN)]).toEqual(['0:00', '1:15', '1:01:01', '0:00'])
    expect([duration(28), duration(3600), duration(5460)]).toEqual(['28 sec', '1 h', '1 h 31 min'])
    expect(message(new Error("Error invoking remote method 'x:y': Error: Too bad."))).toBe('Too bad.')
  })
})

describe('progress', () => {
  const now = new Date(2026, 11, 26, 15).getTime()
  const take = (day: number, cue: string, total: number, deltas: number[] = [], kana = 'かきく'): TakeMeta => ({
    id: `${day}${cue}${total}`, mediaId: 'm', cueId: cue, cueText: cue, cueStart: 0, cueEnd: 1, mode: 'shadow', total, grade: 'B', parts: { melody: 1, rhythm: 1, sound: 1 },
    morae: deltas.map((deltaSt, i) => ({ kana: kana[i], deltaSt })), createdAt: daysBack(now, day) + 10 * 3600_000,
  })
  it('counts lines, not takes, and keeps the streak alive until tonight', () => {
    const takes = [take(1, 'a', 50), take(1, 'a', 70), take(1, 'b', 60), take(2, 'a', 40), take(4, 'a', 40)]
    expect([...byDay(takes).values()][0]).toMatchObject({ lines: 2, takes: 3, average: 60 })
    expect(streak(takes, now)).toBe(2)
    expect(streak([take(0, 'a', 1), ...takes], now)).toBe(3)
    expect(streak([take(2, 'a', 1)], now)).toBe(0)
  })
  it('reports habits and ignores scatter', () => {
    const takes = Array.from({ length: 8 }, (_, i) => take(0, `c${i}`, 60, [2 + (i % 2) * 0.2, i % 2 ? 3 : -3, 0.1]))
    expect(weakKana(takes).map((w) => w.label)).toEqual(['か'])
    expect(weakPatterns(takes).map((w) => w.label)).toEqual(['The first kana of a line'])
    expect(weakKana(takes.slice(0, 3))).toEqual([])
  })
  it('keeps takes of single words out of what is said about lines', () => {
    const word = (day: number, total: number, deltas: number[] = []): TakeMeta => ({ ...take(day, 'a', total, deltas), part: { from: 1, to: 1 } })
    const day = [...byDay([word(0, 99), take(0, 'b', 60)]).values()][0]
    expect(day).toMatchObject({ lines: 1, takes: 2, average: 60 })
    expect([...byDay([word(0, 99)]).values()][0]).toMatchObject({ lines: 0, takes: 1, average: 0 })
    expect(streak([word(0, 99)], now)).toBe(1)
    expect(lineStats([word(0, 99), take(0, 'a', 60)])).toMatchObject([{ count: 1, best: 60 }])
    const high = Array.from({ length: 8 }, () => word(0, 60, [2, 0, 0]))
    expect(weakPatterns(high)).toEqual([])
    expect(weakKana(high).map((w) => w.label)).toEqual(['か'])
  })
  it('tracks the first and best score of a line', () => {
    expect(lineStats([take(0, 'a', 80), take(2, 'a', 50), take(1, 'a', 90)])[0]).toMatchObject({ count: 3, best: 90, first: 50 })
  })
})

describe('picked words', () => {
  // 今日は、いい天気。 one kana every 0.2 s from 10 s on; pitch falls 1 semitone per kana
  const text = line([['今日', 'きょう', [['今日', 'きょう']]], ['は', 'わ', [['は']]], ['、', '', [['、']]], ['いい', 'いい', [['いい']]], ['天気', 'てんき', [['天気', 'てんき']]], ['。', '', [['。']]]])
  const timings = text.morae.map((_, i) => ({ start: 10 + i * 0.2, end: 10.2 + i * 0.2 }))
  const points = Array.from({ length: 161 }, (_, i) => ({ t: 10 + i / 100, st: 4 - Math.floor(i / 20) }))
  const whole: LineData = {
    cue: { id: 'c1', start: 10, end: 11.6, text: '今日は、いい天気。', words: [{ text: '今日は', start: 10, end: 10.6 }, { text: 'いい天気', start: 10.6, end: 11.6 }] },
    text, kana: writtenMorae(text), timings, points, heights: moraHeights(points, timings), centreHz: 200, voiced: true, range: { lo: -6, hi: 6 }, settled: true,
  }
  it('puts a range in order and drops punctuation at its ends', () => {
    expect(trimRange(text, { from: 9, to: 2 })).toEqual({ from: 3, to: 4 })
    expect(trimRange(text, { from: 1, to: 3 })).toEqual({ from: 1, to: 3 })
    expect(trimRange(text, { from: 2, to: 2 })).toBeNull()
    expect(trimRange({ text: '', tokens: [], morae: [] }, { from: 0, to: 0 })).toBeNull()
    expect([covers(undefined, { from: 0, to: 4 }), covers({ from: 1, to: 3 }, { from: 3, to: 3 }), covers({ from: 1, to: 3 }, { from: 3, to: 4 })]).toEqual([true, true, false])
    expect([sameRange(null, null), sameRange(null, { from: 0, to: 0 })]).toEqual([true, false])
  })
  it('counts tokens and kana of the slice from zero', () => {
    const s = sliceText(text, { from: 1, to: 4 })
    expect(s.text).toBe('は、いい天気')
    expect(s.tokens.map((t) => [t.moraStart, t.moraCount])).toEqual([[0, 1], [1, 0], [1, 2], [3, 3]])
    expect(s.morae.map((m) => m.tokenIndex)).toEqual([0, 2, 2, 3, 3, 3])
    expect(text.tokens[4].moraStart).toBe(5)
  })
  it('cuts the words out with a little room, centred on their own', () => {
    const s = sliceLine(whole, { from: 3, to: 3 })!
    expect(s.kana).toEqual(['い', 'い'])
    expect(s.cue).toMatchObject({ id: 'c1', text: 'いい', words: [{ text: 'いい天気' }] })
    expect(s.cue.start).toBeCloseTo(10.56)
    expect(s.cue.end).toBeCloseTo(11.04)
    expect(s.points[0].t).toBeGreaterThanOrEqual(s.cue.start)
    expect(s.points.at(-1)!.t).toBeLessThanOrEqual(s.cue.end)
    expect(s.heights[0] - s.heights[1]).toBeCloseTo(1)
    expect(Math.abs(s.heights[0] + s.heights[1])).toBeLessThanOrEqual(1)
    // the same pitch as before, only measured from another centre
    expect(s.centreHz * 2 ** (s.heights[0] / 12)).toBeCloseTo(200 * 2 ** (whole.heights[3] / 12))
    expect(s.range.hi - s.range.lo).toBeCloseTo(12)
    expect(sliceLine(whole, { from: 0, to: 5 })!.cue).toMatchObject({ start: 10, end: 11.6 })
    expect(sliceLine({ ...whole, timings: [] }, { from: 0, to: 0 })).toBeNull()
  })
  const result = (morae: MoraResult[]) => ({ morae }) as TakeResult
  it('finds the words in a slow recording', () => {
    const morae = timings.map((_, index): MoraResult => ({ index, verdict: index === 4 ? 'missed' : 'ok', ...(index === 4 ? {} : { takeStart: 1 + index * 0.5, takeEnd: 1.5 + index * 0.5 }) }))
    const view = { line: whole, result: result(morae), offset: 1, rate: 1 }
    expect(wordsInTake(view, { from: 4, to: 4 })).toEqual({ from: 3.5, to: 5 })
    expect(wordsInTake(view, { from: 3, to: 3 })).toEqual({ from: 2.5, to: 3 })
    const part = { from: 3, to: 4 }
    const some = { line: sliceLine(whole, part)!, result: result(morae.slice(0, 5).map((m, index) => ({ ...m, index }))), offset: 1, rate: 1, part }
    expect(wordsInTake(some, { from: 4, to: 4 })).toEqual({ from: 2, to: 3 })
    expect(wordsInTake(some, { from: 1, to: 4 })).toBeNull()
  })
  it('falls back to the clock of the line, and says so when a word was not heard', () => {
    const morae = timings.map((_, index): MoraResult => ({ index, verdict: index < 3 ? 'missed' : 'ok', deltaSec: 0.1 }))
    const at = wordsInTake({ line: whole, result: result(morae), offset: 1, rate: 0.5 }, { from: 3, to: 3 })!
    expect(at.from).toBeCloseTo(1 + 0.7 / 0.5)
    expect(at.to).toBeCloseTo(1 + 0.7 / 0.5 + 0.8)
    expect(wordsInTake({ line: whole, result: result(morae), offset: 1, rate: 1 }, { from: 0, to: 1 })).toBeNull()
  })
  it('follows the kana while a recording plays', () => {
    const at = takeToLine(timings, [{ index: 0, verdict: 'ok', takeStart: 1, takeEnd: 2 }, { index: 2, verdict: 'ok', takeStart: 2.5, takeEnd: 3 }], 1)!
    expect([0.5, 1.5, 2.5, 3, 3.5].map((t) => +at(t).toFixed(3))).toEqual([9.5, 10.1, 10.4, 10.6, 11.1])
    expect(takeToLine(timings, [], 1)).toBeNull()
  })
  it('gives a short word time, and stops soon after it', () => {
    const o = { lineSec: 0.2, longestPause: 0, words: true }
    expect(isFinished({ ...o, spoken: 0.9, quiet: 0.7 })).toBe(false)
    expect(isFinished({ ...o, spoken: 1.1, quiet: 0.85 })).toBe(true)
    expect(isFinished({ ...o, spoken: 2.5, quiet: 0 })).toBe(false)
    expect(isFinished({ ...o, spoken: 3.5, quiet: 0 })).toBe(true)
    expect(isFinished({ lineSec: 3, longestPause: 1, words: false, spoken: 1.5, quiet: 2 })).toBe(false)
  })
  it('picks saved recordings that still fit the line', () => {
    const t = (id: string, o: Partial<TakeMeta> = {}) => ({ id, cueId: 'c1', cueText: whole.cue.text, audioUrl: 'x', ...o }) as TakeMeta
    const all = [t('silent', { audioUrl: undefined }), t('word', { part: { from: 4, to: 4 }, cueText: '天気' }), t('edited', { cueText: 'old' }), t('gone', { part: { from: 3, to: 9 }, cueText: 'いい' }), t('line'), t('other', { cueId: 'c2' })]
    expect(takesWith(all, whole.cue, text, { from: 4, to: 4 }).map((x) => x.id)).toEqual(['word', 'line'])
    expect(takesWith(all, whole.cue, text, { from: 3, to: 4 }).map((x) => x.id)).toEqual(['line'])
  })
  it('reads back what it saved', () => {
    const r = decodeWav(encodeWav({ samples: new Float32Array([0, 0.5, -0.25]), sampleRate: 48000 }))
    expect(r.sampleRate).toBe(48000)
    expect(r.peak).toBeCloseTo(0.5, 3)
    expect([...r.samples].map((v) => +v.toFixed(3))).toEqual([0, 0.5, -0.25])
    expect(() => decodeWav(new ArrayBuffer(8))).toThrow('damaged')
  })
})

describe('editing lines', () => {
  const cues = [{ id: '1', start: 0, end: 2, text: 'あめがふる' }, { id: '2', start: 2, end: 3, text: 'かさ' }]
  it('joins and splits', () => {
    const joined = mergeCues(cues, 0)
    expect(joined).toHaveLength(1)
    expect(joined[0]).toMatchObject({ start: 0, end: 3, text: 'あめがふるかさ' })
    expect(mergeCues(cues, 1)).toBe(cues)
    expect(splitCue(cues, 0, 3, 1.1).map((c) => [c.start, c.end, c.text])).toEqual([[0, 1.1, 'あめが'], [1.1, 2, 'ふる'], [2, 3, 'かさ']])
  })
  it('cuts where the voice reaches the character', () => {
    const l = line([['今日', 'きょう', [['今日', 'きょう']]], ['は', 'は', [['は']]]])
    const t = [0, 1, 2].map((i) => ({ start: i, end: i + 1 }))
    expect(timeOfChar({ id: 'x', start: 0, end: 3, text: '今日は' }, 2, l, t)).toBe(2)
  })
})
