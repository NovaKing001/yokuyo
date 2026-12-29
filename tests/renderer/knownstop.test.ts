import { expect, it } from 'vitest'
import type { KnownLevel, KnownWords } from '../../src/shared/types'
import { mergeSettings } from '../../src/main/settings'
import { analyzeLine } from '../../src/engine/text/analyze'
import { wordsWith } from '../../src/renderer/src/lib/knownStop'
import { textTools } from '../engine/helpers'

const hits = async (line: string, own: KnownWords['own'], levels: KnownLevel[]) => wordsWith(analyzeLine(line, await textTools()), { own, asb: {}, asbBase: {}, anki: {} }, levels)
const count = async (...a: Parameters<typeof hits>) => (await hits(...a)).length

it('counts the different words of a line that have a status', async () => {
  const own = { 雨: 5, 降る: 5, 持つ: 2 } as const
  const line = '雨が降っているから、傘を持っていきます。'
  expect(await count(line, own, [0])).toBe(1)
  expect(await count(line, own, [0, 2])).toBe(2)
  expect(await count(line, own, [5])).toBe(2)
  expect(await count(line, own, [1])).toBe(0)
  expect(await count(line, own, [])).toBe(0)
  // endings go with their word, and the same word counts once
  expect(await count('食べて、食べた', {}, [0])).toBe(1)
})
it('counts する after another word when it has a status of its own', async () => {
  expect(await count('勉強しました', { 勉強: 5 }, [0, 1])).toBe(0)
  expect(await count('勉強しました', { 勉強: 5, する: 1 }, [0, 1])).toBe(1)
})
it('counts a phrase that was marked as one once', async () => {
  expect(await count('お疲れさまでした', { お疲れさまでした: 1 }, [0, 1])).toBe(1)
  expect(await count('気がしたから帰る', { 気がする: 1, 帰る: 5 }, [0, 1])).toBe(1)
})
it('keeps the choice, and only what makes sense', () => {
  expect(mergeSettings({ watchStopLevels: [2, 9, 'x', -1], watchStopWords: 0 })).toMatchObject({ watchStop: false, watchStopLevels: [2, -1], watchStopWords: 0 })
  expect(mergeSettings({ watchStopWords: 'all', watchStopLevels: 3 })).toMatchObject({ watchStopLevels: [0, 1], watchStopWords: 1 })
})
it('says where they are, the first one first', async () => {
  const line = '雨が降っているから、傘を持っていきます。'
  const found = await hits(line, { 雨: 5, 降る: 5 }, [0])
  expect(found.map((h) => line.slice(h.at)[0])).toEqual(['傘', '持'])
  expect(found[1].names).toEqual(['持つ', '持っ'])
})
