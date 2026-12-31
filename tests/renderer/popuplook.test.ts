import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { fontCss } from '@shared/popup'
import { mergeSettings } from '../../src/main/settings'
import { pictureRoom, placeAt } from '../../src/renderer/src/popup/place'

const word = [{ left: 100, top: 100, right: 140, bottom: 130 }]
const view = { width: 1280, height: 1000 }

test('the height is as before until the user changes it', () => {
  expect(placeAt(word, 400, 2000, view, false).maxHeight).toBe(480)
  expect(placeAt(word, 400, 2000, { width: 1024, height: 680 }, false).maxHeight).toBeCloseTo(374)
  expect(placeAt(word, 400, 2000, view, false, 200).maxHeight).toBe(200)
})
test('a high pop-up still stays inside of the window, beside its word', () => {
  const p = placeAt(word, 400, 2000, view, false, 1000)
  expect(p.maxHeight).toBeGreaterThan(480)
  expect(p.top + p.maxHeight).toBeLessThanOrEqual(1000)
  expect(p.top).toBeGreaterThan(130)
})
test('a settings file can hold anything', () => {
  expect(mergeSettings({ popupText: 9, popupWidth: -3, popupHeight: 'x', popupFont: 'nothing', popupHide: ['titles', 4], popupSolid: 0 }))
    .toMatchObject({ popupText: 1.8, popupWidth: 16, popupHeight: 480, popupFont: '', popupHide: ['titles'], popupSolid: 0.6 })
  expect(mergeSettings(mergeSettings({ popupHide: ['titles'] }), { popupHide: [] }).popupHide).toEqual([])
  expect(DEFAULT_SETTINGS.popupHide).toEqual([])
})
test('the name of a font can’t end its place in the style', () => {
  expect(fontCss('')).toBeUndefined()
  expect(fontCss('own:My "Font"\\; x')).toBe('"My Font; x", var(--font)')
  expect(fontCss('own:mincho')).toBe('"mincho", var(--font)')
})
test('it stays on its side of the word when something opens in it', () => {
  const low = [{ left: 100, top: 600, right: 140, bottom: 640 }]
  expect(placeAt(low, 400, 143, view, false).up).toBe(false)
  expect(placeAt(low, 400, 470, view, false).up).toBe(true)
  const p = placeAt(low, 400, 470, view, false, 480, false)
  expect(p.top).toBe(648)
  expect(p.top + p.maxHeight).toBeLessThanOrEqual(1000)
})
test('a picture that arrives later has room on the side it opens on', () => {
  const low = [{ left: 100, top: 560, right: 140, bottom: 600 }]
  const small = { width: 1180, height: 760 }
  expect(placeAt(low, 400, 140, small, false, 320).up).toBe(false)
  const p = placeAt(low, 400, 140, small, false, 320, undefined, 140 + pictureRoom({ width: 360, height: 60 }, false, 16))
  expect(p.up).toBe(true)
  // Until then it is as high as it is, right above the word.
  expect(p.top).toBe(560 - 140 - 8)
  expect(pictureRoom({ width: 360, height: 60 }, false, 16)).toBe(11 * 16 - 60)
  expect(pictureRoom({ width: 360, height: 300 }, false, 16)).toBeGreaterThan(0)
  expect(pictureRoom({ width: 360, height: 300 }, true, 16)).toBe(15.5 * 16)
})
test('it keeps clear of the whole subtitle, with its other rows and its translation', () => {
  const box = (top: number, bottom: number) => ({ left: 100, top, right: 500, bottom })
  const [first, second] = [[{ left: 200, top: 510, right: 260, bottom: 560 }], [{ left: 200, top: 580, right: 260, bottom: 630 }]]
  const at = (rows: typeof first, height: number, whole: ReturnType<typeof box>, was?: boolean) => placeAt(rows, 400, height, view, false, 480, was, height, whole)
  const two = box(500, 640)
  // A word in the upper row: above the box, and not over the lower row.
  expect(at(first, 200, two)).toMatchObject({ up: true, top: 500 - 200 - 8 })
  // In the lower row: below it, where it fits, and else above both rows.
  expect(at(second, 200, two)).toMatchObject({ up: false, top: 638 })
  expect(at(second, 400, two)).toMatchObject({ up: true, top: 500 - 400 - 8 })
  // One row with a translation under it.
  expect(at(first, 300, box(500, 600)).up).toBe(true)
  // It doesn't jump over a row when it grows.
  for (const height of [200, 460, 900]) expect(at(first, height, two, true).top + Math.min(height, at(first, height, two, true).maxHeight)).toBe(492)
  // Large subtitles in three rows leave less room, and it scrolls instead of covering one.
  const low = at([{ left: 200, top: 420, right: 260, bottom: 500 }], 460, box(230, 640))
  expect(low).toMatchObject({ up: true, maxHeight: 216, top: 230 - 216 - 8 })
  // Too little room above: below everything.
  expect(at([{ left: 200, top: 60, right: 260, bottom: 110 }], 300, box(50, 190))).toMatchObject({ up: false, top: 198 })
})
