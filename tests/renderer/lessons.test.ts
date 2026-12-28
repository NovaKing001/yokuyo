import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROUND, extraKana, isHigh, isReal, lessonClips, makeRound, makeSayRound, parseBook, sayId, patternName, standing } from '@/lib/lessons'

const book = parseBook(JSON.parse(readFileSync('public/lessons/lessons.json', 'utf8')))
const random = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('the lessons', () => {
  it('have a sound, a curve and a time for every kana', () => {
    for (const c of book.clips.values()) {
      expect(existsSync(`public/lessons/${c.file}`), c.file).toBe(true)
      expect(c.times.length).toBe(c.kana.length)
      expect(c.accent).toBeLessThanOrEqual(c.kana.length)
      expect(c.curve.some((v) => v !== null)).toBe(true)
      expect(c.meaning).toBeTruthy()
    }
    expect(readdirSync('public/lessons').length).toBe(book.clips.size + 2)
    for (const l of book.lessons) for (const id of lessonClips(l)) expect(book.clips.has(id)).toBe(true)
  })
  it('pair words with the same kana and another melody', () => {
    for (const l of book.lessons.filter((x) => !x.drills)) for (const [a, b] of l.pairs ?? []) {
      const [x, y] = [book.clips.get(a[0])!, book.clips.get(b[0])!]
      expect(x.kana).toEqual(y.kana)
      expect(x.kana.map((_, i) => isHigh(x.accent, i))).not.toEqual(y.kana.map((_, i) => isHigh(y.accent, i)))
    }
  })
  it('pair sounds that differ in one beat', () => {
    const drills = book.lessons.filter((l) => l.drills)
    expect(drills.map((l) => l.id)).toEqual(['everyday', 'long', 'stop', 'n'])
    for (const l of drills) {
      expect(l.drills!.length).toBe(l.pairs!.length)
      l.pairs!.forEach(([a, b], i) => {
        const [short, long] = [book.clips.get(a[0])!.kana, book.clips.get(b[0])!.kana]
        const at = extraKana(short, long)
        expect([...long.slice(0, at), ...long.slice(at + 1)], long.join('')).toEqual(short)
        const { kind, mid } = l.drills![i]
        expect(mid.length).toBe(8)
        if (kind === 'long') expect('あいうえおー').toContain(long[at])
        else expect(long[at]).toBe(kind === 'stop' ? 'っ' : 'ん')
        for (const id of [...a, ...b]) expect(book.clips.get(id)!.kana.length).toBe(a.includes(id) ? short.length : long.length)
      })
    }
  })
  it('bring back a pair that was said wrong', () => {
    const l = book.lessons.find((x) => x.id === 'long')!
    const id = l.pairs![0][1][0]
    const times = (right: boolean) => Array.from({ length: 300 }, (_, s) => makeSayRound(l, book, [{ lesson: sayId('long'), clip: id, right, at: 0 }], random((s + 1) * 7919))).filter((r) => r.some((p) => p.long.id === id)).length
    expect(makeSayRound(l, book, []).length).toBe(5)
    expect(times(false)).toBeGreaterThan(times(true) * 1.8)
  })
  it('use real voices only where they say so', () => {
    expect(book.lessons.filter((l) => lessonClips(l).every((id) => isReal(book.clips.get(id)!))).map((l) => l.id)).toEqual(['pairs', 'two', 'three', 'four', 'long', 'stop', 'n'])
  })
  it('ask ten different things, and every answer about equally often', () => {
    for (const l of book.lessons) for (let s = 1; s < 40; s++) {
      const round = makeRound(l, book, [], random(s * 7919))
      expect(round.length).toBe(ROUND)
      expect(new Set(round.map((q) => q.clip.id)).size).toBe(ROUND)
      const n = round[0].choices.length
      const counts = Array.from({ length: n }, (_, i) => round.filter((q) => q.answer === i).length)
      expect(Math.max(...counts) - Math.min(...counts), l.id).toBeLessThanOrEqual(2)
      for (const q of round) {
        expect(q.choices[q.answer].accent).toBe(q.clip.accent)
        if (l.drills) expect(new Set(q.choices.map((c) => c.kana!.join(''))).size).toBe(2)
        else expect(new Set(q.choices.map((c) => q.clip.kana.map((_, i) => isHigh(c.accent, i)).join())).size).toBe(q.choices.length)
      }
    }
  })
  it('bring back what was missed', () => {
    const l = book.lessons.find((x) => x.id === 'two')!
    const times = (right: boolean) => Array.from({ length: 200 }, (_, s) => makeRound(l, book, [{ lesson: 'two', clip: l.clips![0], right, at: 0 }], random(s + 1))).filter((r) => r.some((q) => q.clip.id === l.clips![0])).length
    expect(times(false)).toBeGreaterThan(times(true) * 1.8)
  })
  it('name the melodies', () => {
    expect([0, 1, 2].map((a) => patternName(a, ['か', 'み']))).toEqual(['Rises and stays up', 'Falls after か', 'Rises at the end'])
    expect([0, 2].map((a) => patternName(a, ['は', 'な', 'が'], true))).toEqual(['Stays up on が', 'Falls on が'])
  })
  it('sum up the last answers', () => {
    expect(standing('two', [])).toBeNull()
    expect(standing('two', [1, 0, 1, 1].map((r) => ({ lesson: 'two', clip: 'x', right: !!r, at: 0 })))).toEqual({ count: 4, share: 0.75 })
  })
})
