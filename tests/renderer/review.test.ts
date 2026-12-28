import { describe, expect, it } from 'vitest'
import type { LineText, ReviewEntry, SavedMora, TakeMeta } from '@shared/types'
import { chances, compare, habitReport, isLongVowel, WEEK, type HabitId } from '@/lib/habits'
import { allWords, lineOf, nextDue, standings, STEPS, today, wordsInTake } from '@/lib/review'
import { heightsOf, thenNow } from '@/lib/thennow'
import { daysBack } from '@/progress/stats'

const DAY = 86_400_000
const NOW = new Date(2026, 11, 27, 15).getTime()
const EKI: LineText = {
  text: '駅はどこですか。',
  tokens: ([['駅', 'えき', '名詞', 1], ['は', 'は', '助詞', undefined], ['どこ', 'どこ', '名詞', 1], ['です', 'です', '助動詞', undefined], ['か', 'か', '助詞', undefined], ['。', '', '記号', undefined]] as const).reduce<LineText['tokens']>((all, [surface, reading, pos, accent]) => {
    const p = all[all.length - 1]
    return [...all, { surface, reading, pos, accent, furigana: [{ text: surface, ...(surface === '駅' ? { ruby: reading } : {}) }], moraStart: p ? p.moraStart + p.moraCount : 0, moraCount: reading.length }]
  }, []),
  morae: [...'えきはどこですか'].map((kana, i) => ({ kana, tokenIndex: [0, 0, 1, 2, 2, 3, 3, 4][i], high: i === 0 || i === 3, dropAfter: i === 0 || i === 3 })),
}
let n = 0
const take = (o: Partial<TakeMeta> & { scores?: number[] } = {}): TakeMeta => ({
  id: `t${n++}`, mediaId: 'm', cueId: 'c1', cueText: EKI.text, cueStart: 1, cueEnd: 3, mode: 'shadow', total: 70, grade: 'B', parts: { melody: 70, rhythm: 70, sound: 70 }, createdAt: NOW - 3600_000, audioUrl: 'x',
  morae: (o.scores ?? [30, 40, 90, 50, 60, 90, 90, 90]).map((score, i) => ({ kana: [...'えきはどこですか'][i], score, deltaSt: i === 1 ? 3.2 : 0 })), ...o,
})
const texts = new Map([[EKI.text, EKI], ['どこ', { text: 'どこ', tokens: [{ ...EKI.tokens[2], moraStart: 0 }], morae: EKI.morae.slice(3, 5).map((m) => ({ ...m, tokenIndex: 0 })) }]])

describe('weak words', () => {
  it('are the content words with the lowest scores', () => {
    const words = allWords([take()], texts)
    expect([...words.keys()].slice(0, 2)).toEqual(['駅|えき', 'どこ|どこ'])
    expect([...words.values()].some((w) => /^[はか]$/.test(w.surface))).toBe(false)
    expect(words.get('駅|えき')).toMatchObject({ range: { from: 0, to: 0 }, slip: 'き was 3.2 semitones too high' })
    expect(today(words, [], NOW).map((d) => d.word.surface)).toEqual(['駅', 'どこ'])
  })
  it('are found in takes of picked words too, and counted in the whole line', () => {
    const part = take({ cueText: 'どこ', part: { from: 2, to: 2 }, morae: [{ kana: 'ど', score: 95 }, { kana: 'こ', score: 95 }], createdAt: NOW })
    expect(wordsInTake(part, texts.get('どこ')!)[0].range).toEqual({ from: 2, to: 2 })
    // the newest take counts most
    expect(allWords([take(), part], texts).get('どこ|どこ')!.score).toBeGreaterThan(72)
  })
  it('keep the sentence they are from', () => {
    const part = take({ cueText: 'どこ', part: { from: 2, to: 2 }, morae: [{ kana: 'ど', score: 20 }, { kana: 'こ', score: 20 }], createdAt: NOW })
    expect(allWords([part, take()], texts).get('どこ|どこ')!.line).toBe(EKI.text)
    // a whole line is its own sentence, and without one there is nothing to show
    expect(allWords([take()], texts).get('どこ|どこ')!.line).toBeUndefined()
    expect(allWords([part], texts).get('どこ|どこ')!.line).toBeUndefined()
  })
  it('are left alone when the line was read differently', () => {
    expect(wordsInTake(take({ morae: [{ kana: 'あ', score: 1 }] }), EKI)).toEqual([])
  })
  it('are looked up again after the subtitles changed', () => {
    const word = allWords([take()], texts).get('駅|えき')!
    const cue = { id: 'c1', start: 1, end: 3, text: EKI.text }
    expect(lineOf(word, [{ ...cue, id: 'other', text: 'x' }, cue])).toBe(1)
    expect(lineOf(word, [{ ...cue, id: 'new', start: 2 }])).toBe(0)
    expect(lineOf(word, [{ ...cue, text: '違う' }])).toBe(-1)
    // The line was split: the word is in its second half now.
    expect(lineOf(word, [{ ...cue, id: 'a', end: 1.5, text: 'さて、' }, { ...cue, id: 'b', start: 1.5, text: EKI.text.slice(0, 5) }])).toBe(1)
  })
})

describe('the schedule', () => {
  const say = (score: number, daysAgo: number): ReviewEntry => ({ card: '駅|えき', score, at: NOW - daysAgo * DAY })
  const words = allWords([take()], texts)
  const due = (log: ReviewEntry[]) => Math.round((standings(log).get('駅|えき')!.due - daysBack(log[log.length - 1].at, 0)) / DAY)
  it('waits longer each time a word goes well', () => {
    expect(due([say(90, 10)])).toBe(STEPS[0])
    expect(due([say(90, 10), say(85, 9)])).toBe(STEPS[1])
    expect(due([say(90, 10), say(85, 9), say(88, 6)])).toBe(STEPS[2])
  })
  it('stays where it is after a middling try and starts over after a bad one', () => {
    expect(due([say(90, 10), say(85, 9), say(70, 6)])).toBe(STEPS[1])
    expect(due([say(90, 10), say(85, 9), say(30, 6)])).toBe(STEPS[0])
  })
  it('counts only the first try of a day', () => {
    expect(due([say(30, 1), { ...say(95, 1), at: NOW - DAY + 60_000 }])).toBe(1)
    expect(standings([say(30, 1), { ...say(95, 1), at: NOW - DAY + 60_000 }]).get('駅|えき')!.score).toBe(30)
  })
  it('brings a word back on its day, and not before', () => {
    expect(today(words, [say(90, 0)], NOW).map((d) => d.word.surface)).toEqual(['どこ'])
    expect(nextDue(words, [say(90, 0)], NOW)).toBe(daysBack(NOW, -1))
    expect(today(words, [say(90, 1)], NOW)[0]).toMatchObject({ word: { surface: '駅' }, standing: { step: 1 } })
  })
  it('lets go of learned and dropped words', () => {
    const well = [100, 99, 96, 89, 73, 38].map((d) => say(95, d))
    expect(standings(well).get('駅|えき')!.due).toBe(Infinity)
    expect(today(words, [{ card: '駅|えき', drop: true, at: NOW - 5 * DAY }], NOW).map((d) => d.word.surface)).toEqual(['どこ'])
  })
  it('begins at most five new words a day', () => {
    const many = new Map(Array.from({ length: 12 }, (_, i) => [`w${i}`, { ...words.get('駅|えき')!, card: `w${i}`, score: i }]))
    expect(today(many, [], NOW).length).toBe(5)
    expect(today(many, [{ card: 'w0', score: 90, at: NOW - 1000 }, { card: 'w1', score: 90, at: NOW - 900 }], NOW).length).toBe(3)
  })
})

// ───────── habits ─────────
const said = (kana: string, ref: number[], own: number[], o: Partial<TakeMeta> = {}, len: number[] = []): TakeMeta =>
  take({ morae: [...kana].map((k, i): SavedMora => ({ kana: k, score: 60, refSt: ref[i], deltaSt: own[i] - ref[i], refLen: 0.15, len: 0.15 * (len[i] ?? 1) })), ...o })
const hits = (t: TakeMeta) => chances(t).filter((c) => c.hit).map((c) => c.habit)

describe('habits', () => {
  it('hears a peak that comes one kana late or early', () => {
    expect(hits(said('えきはどこ', [4, 0, -1, 3, -1], [1, 4, 0, 1, 3]))).toEqual(['late', 'late', 'high-end'].slice(0, 3))
    // Upside down is not late, and the tip for a late peak would make it no better.
    expect(hits(said('えきはどこ', [4, 0, -1, 3, -1], [-4, 0, 1, -3, 1]))).not.toContain('late')
    expect(hits(said('たまごです', [-2, 3, 0, -2, -3], [2, -3, 0, 2, 3]))).not.toContain('late')
    expect(hits(said('たまごです', [-2, 3, 0, -2, -3], [3, 1, 0, -2, -3]))).toContain('early')
    expect(hits(said('えきはどこ', [4, 0, -1, 3, -1], [4, 0, -1, 3, -1]))).toEqual([])
  })
  it('hears small falls, high starts and endings that stay up', () => {
    expect(hits(said('えきはです', [4, 0, -2, -2, -3], [2, 1, 0.5, -1, -2]))).toContain('small-fall')
    expect(hits(said('さくらです', [-3, 2, 2, 0, -3], [2, 2, 2, 0, -3]))).toContain('high-start')
    expect(hits(said('さくらです', [-3, 2, 2, 0, -3], [-3, 2, 2, 0, 1]))).toContain('high-end')
  })
  it('hears a flat voice and beats that are cut short, at any pace', () => {
    const flat = [0, 0, 0, 0, 0]
    expect(hits(said('さくらです', flat, flat, { span: { yours: 2, original: 8 } }))).toEqual(['flat'])
    expect(hits(said('きってです', flat, flat, {}, [2, 0.8, 2, 2, 2]))).toEqual(['short-stop'])
    expect(hits(said('とおるのは', flat, flat, {}, [0.7, 0.3, 0.7, 0.7, 0.7]))).toEqual(['short-long'])
    expect(hits(said('てんきです', flat, flat, {}, [2, 2, 2, 2, 2]))).toEqual([])
  })
  it('knows long vowels by their kana', () => {
    const at = (s: string) => [...s].map((_, i) => isLongVowel([...s], i))
    expect(at('びーる')).toEqual([false, true, false])
    expect(at('おばあさん')).toEqual([false, false, true, false, false])
    expect(at('せんせい')).toEqual([false, false, false, true])
    expect(at('いえ')).toEqual([false, false])
  })
  const late = (i: number, on: boolean, at: number) => said('えきはです', [4, 0, -1, -1, -2], on ? [1, 4, 0, -1, -2] : [4, 0, -1, -1, -2], { createdAt: at - i * 1000, cueId: `c${i}` })
  it('reports what happens often, with lines to practice', () => {
    const r = habitReport(Array.from({ length: 12 }, (_, i) => late(i, i < 8, NOW)), NOW)
    expect(r.now.map((h) => h.id)).toEqual<HabitId[]>(['late'])
    expect(r.now[0]).toMatchObject({ now: { hits: 8, of: 12 }, trend: 'unknown' })
    expect(r.now[0].examples.length).toBe(3)
  })
  it('says nothing after a few takes, or about takes from before 1.5', () => {
    expect(habitReport(Array.from({ length: 5 }, (_, i) => late(i, true, NOW)), NOW).now).toEqual([])
    expect(habitReport(Array.from({ length: 30 }, () => take()), NOW)).toEqual({ takes: 0, now: [], gone: [] })
  })
  it('sees a habit fade, and a difference that could be luck', () => {
    const before = Array.from({ length: 12 }, (_, i) => late(i, i < 10, NOW - WEEK - 1000))
    const r = habitReport([...before, ...Array.from({ length: 12 }, (_, i) => late(i, i < 4, NOW))], NOW)
    expect(r.now[0].trend).toBe('better')
    expect(habitReport([...before, ...Array.from({ length: 12 }, (_, i) => late(i, i < 1, NOW))], NOW).gone.map((h) => h.id)).toEqual(['late'])
    expect(compare({ hits: 5, of: 10 }, { hits: 6, of: 10 })).toBe('same')
  })
})

describe('then and now', () => {
  it('puts the first recording next to the latest, greatest progress first', () => {
    const list = thenNow([
      take({ id: 'a', total: 50, createdAt: 1 }), take({ id: 'b', total: 60, createdAt: 2 }), take({ id: 'c', total: 80, createdAt: 3 }), take({ id: 'gone', total: 1, createdAt: 0, audioUrl: undefined }),
      take({ id: 'd', cueId: 'c2', total: 40, createdAt: 1 }), take({ id: 'e', cueId: 'c2', total: 90, createdAt: 5 }), take({ id: 'f', cueId: 'c3' }),
    ])
    expect(list.map((p) => [p.first.id, p.latest.id, p.count])).toEqual([['d', 'e', 2], ['a', 'c', 3]])
  })
  it('draws both on the original’s scale', () => {
    const [p] = thenNow([said('えき', [4, 0], [1, 4], { createdAt: 1 }), said('えき', [4, 0], [4, 1], { createdAt: 2 })])
    expect(heightsOf(p)).toMatchObject({ original: [4, 0], first: [1, 4], latest: [4, 1] })
    expect(heightsOf({ ...p, first: take(), latest: take() })).toBeNull()
  })
})
