import { describe, expect, it } from 'vitest'
import type { CurvePoint, LineText, TakeMeta } from '../../src/shared/types'
import { findTakeOffset, fitLine, longestGap, moraHeights, spreadLabels, stRange, voicedRuns } from '../../src/renderer/src/lib/geometry'
import { ankiFurigana, partMorae, splitMorae, writtenMorae } from '../../src/renderer/src/lib/kana'
import { findYoutubeUrl, preselectSubtitles, shortSubtitleList } from '../../src/renderer/src/lib/youtube'
import { clock, duration, message } from '../../src/renderer/src/lib/format'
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
  it('tracks the first and best score of a line', () => {
    expect(lineStats([take(0, 'a', 80), take(2, 'a', 50), take(1, 'a', 90)])[0]).toMatchObject({ count: 3, best: 90, first: 50 })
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
