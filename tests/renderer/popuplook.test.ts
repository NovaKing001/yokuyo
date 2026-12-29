import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { fontCss } from '@shared/popup'
import { mergeSettings } from '../../src/main/settings'
import { placeAt } from '../../src/renderer/src/popup/place'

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
