import { expect, test } from 'vitest'
import { hasDrawing, isDrawing } from '@shared/pictures'
import { SHORTCUTS } from '@shared/shortcuts'
import type { DefNode, OwnEntry, OwnFound } from '@shared/types'
import { mergeSettings } from '../../src/main/settings'
import { mergeEntries } from '../../src/renderer/src/dictionary/Definitions'
import { onlyShape, standsAlone } from '../../src/renderer/src/pictures/shrink'

const entry = (term: string, text: string, reading = 'ありがとう'): OwnEntry => ({ term, reading, tags: [], defs: [[text]] })
test('the same text under several spellings is shown once, and keeps its place for what is highlighted in it', () => {
  const merged = mergeEntries([entry('有る', 'x', 'ある'), entry('有難う', 'お礼'), entry('有り難う', 'お礼'), entry('有難う', '別')])
  expect(merged.map((m) => [m.at, m.terms.join()])).toEqual([[0, '有る'], [1, '有難う,有り難う'], [3, '有難う']])
  expect(mergeEntries([entry('辛い', 'x', 'からい'), entry('辛い', 'x', 'つらい')])).toHaveLength(2)
})
test('a sign or a logo is no picture of the word', () => {
  const image = (more: object) => ({ path: 'a.png', alt: '', ...more })
  expect([{}, { width: 200, height: 90 }, { width: 12, em: true }].map((m) => isDrawing(image(m)))).toEqual([true, true, true])
  expect([{ mono: true, width: 200 }, { width: 16, height: 16 }, { width: 1, height: 1, em: true }, { sign: true }].map((m) => isDrawing(image(m)))).toEqual([false, false, false, false])
  const found = (n: DefNode): OwnFound[] => [{ id: 'd', title: 'D', accents: [], entries: [{ term: 'x', reading: '', tags: [], defs: [[{ tag: 'div', content: ['a', n] }]] }] }]
  expect([hasDrawing(found({ tag: 'img', image: image({}) })), hasDrawing(found({ tag: 'img', image: image({ mono: true }) })), hasDrawing([])]).toEqual([true, false, false])
})
test('a drawing in color needs no white behind it, black lines and photos do', () => {
  const pixels = (...p: number[][]) => new Uint8ClampedArray(p.flat())
  const [none, red, black] = [[0, 0, 0, 0], [220, 60, 60, 255], [10, 10, 10, 255]]
  expect(standsAlone(pixels(none, red, red, black))).toBe(true)
  expect(standsAlone(pixels(none, none, black, black))).toBe(false)
  expect(standsAlone(pixels(red, red, black, red))).toBe(false)
  // only a black sign on nothing can be filled with the color of the text
  expect([[none, black, black], [none, black, red], [black, black]].map((p) => onlyShape(pixels(...p)))).toEqual([true, false, false])
})
test('the reading is above the word unless something else is chosen', () => {
  expect([mergeSettings({}).popupLayout, mergeSettings({ popupLayout: 'under' }).popupLayout, mergeSettings({ popupLayout: 'x' }).popupLayout]).toEqual(['above', 'under', 'above'])
  // What sends words to other sites waits until it is asked for.
  expect(mergeSettings({})).toMatchObject({ popupOneDict: true, pictureAuto: false, wordRecordings: false })
  expect(SHORTCUTS.wordNext.keys).toEqual(['Shift+ArrowRight'])
})
