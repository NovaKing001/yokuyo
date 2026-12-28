import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { accentWord } from '@/lib/accentword'
import { clipFall, makePitchRound, parseBook, sayId } from '@/lib/lessons'
import { sliceText } from '@/lib/words'
import { analyzeLine } from '../../src/engine/text/analyze'
import { AME, textTools } from '../engine/helpers'

const book = parseBook(JSON.parse(readFileSync('public/lessons/lessons.json', 'utf8')))
const random = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('the word whose accent is judged', () => {
  const of = async (from: number, to = from) => { const w = accentWord({ text: sliceText(analyzeLine(AME, await textTools()), { from, to }) }); return w && [w.kana.join(''), w.fall, w.pattern] }
  it('is one word, with its particle', async () => {
    expect(await of(0)).toEqual(['あめ', 1, 'atamadaka'])
    expect(await of(0, 1)).toEqual(['あめが', 1, 'atamadaka'])
  })
  it('is never a longer piece, a single kana or nothing', async () => {
    expect(await of(0, 6)).toBeNull()
    expect(await of(1)).toBeNull()
    expect(accentWord({ text: null })).toBeNull()
  })
  it('leaves out what follows a long word', async () => {
    const text = analyzeLine('友達が', await textTools())
    expect(accentWord({ text })).toMatchObject({ kana: ['と', 'も', 'だ', 'ち'], all: ['と', 'も', 'だ', 'ち', 'が'], fall: 0 })
  })
})

describe('saying the pitch pairs', () => {
  it('asks for both words, which can always be told apart', () => {
    for (const id of ['pairs', 'particle', 'more-pairs']) {
      const l = book.lessons.find((x) => x.id === id)!
      for (let s = 1; s < 20; s++) {
        const round = makePitchRound(l, book, [], random(s * 7919))
        expect(round.length).toBe(5)
        for (const [a, b] of round) { expect(a.kana).toEqual(b.kana); expect(clipFall(a)).not.toBe(clipFall(b)); expect(a.kana.length).toBeLessThanOrEqual(4) }
      }
    }
  })
  it('brings back a pair that went wrong', () => {
    const l = book.lessons.find((x) => x.id === 'pairs')!
    const id = l.pairs![0][0][0]
    const times = (right: boolean) => Array.from({ length: 300 }, (_, s) => makePitchRound(l, book, [{ lesson: sayId('pairs'), clip: id, right, at: 0 }], random((s + 1) * 7919))).filter((r) => r.flat().some((c) => c.id === id)).length
    expect(times(false)).toBeGreaterThan(times(true) * 1.8)
  })
})
