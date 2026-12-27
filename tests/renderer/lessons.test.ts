import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROUND, isHigh, isReal, lessonClips, makeRound, parseBook, patternName, standing } from '@/lib/lessons'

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
    for (const l of book.lessons) for (const [a, b] of l.pairs ?? []) {
      const [x, y] = [book.clips.get(a[0])!, book.clips.get(b[0])!]
      expect(x.kana).toEqual(y.kana)
      expect(x.kana.map((_, i) => isHigh(x.accent, i))).not.toEqual(y.kana.map((_, i) => isHigh(y.accent, i)))
    }
  })
  it('use real voices only where they say so', () => {
    expect(book.lessons.filter((l) => lessonClips(l).every((id) => isReal(book.clips.get(id)!))).map((l) => l.id)).toEqual(['pairs', 'two', 'three', 'four'])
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
        expect(new Set(q.choices.map((c) => q.clip.kana.map((_, i) => isHigh(c.accent, i)).join())).size).toBe(q.choices.length)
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
