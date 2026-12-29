import { expect, it } from 'vitest'
import { Drawn } from '../../src/renderer/src/lib/drawn'

const cue = (start: number, end: number, text: string) => ({ id: 'c', start, end, text })
it('takes out what is in the picture already, and nothing else', () => {
  const d = new Drawn([{ start: 1, end: 3, text: 'Harbor Café' }, { start: 5, end: 9, text: '青い空', song: true }])
  expect(d.rest(cue(1, 3, 'Harbor Café!'))).toBe('')
  expect(d.rest(cue(1, 3, 'Harbor Café\nLet’s go'))).toBe('Let’s go')
  expect(d.rest(cue(10, 12, 'Harbor Café'))).toBe('Harbor Café')
  expect(d.rest(cue(5, 9, '♪青い 空♪'))).toBe('')
})
it('knows a song by its syllables, but only songs', () => {
  const parts = ['夜', 'の', '海', 'を', '歩', 'く'].map((text, i) => ({ start: 19 + i * 0.2, end: 23, text }))
  expect(new Drawn(parts.map((p) => ({ ...p, song: true }))).rest(cue(19, 23, '夜の海を歩く'))).toBe('')
  expect(new Drawn(parts).rest(cue(19, 23, '夜の海を歩く'))).toBe('夜の海を歩く')
})
it('goes along when the subtitles are moved', () => {
  const d = new Drawn([{ start: 1, end: 3, text: 'Sign' }], 10)
  expect(d.rest(cue(11, 13, 'Sign'))).toBe('')
  expect(d.rest(cue(1, 3, 'Sign'))).toBe('Sign')
})
