import type { Settings } from './types'

/** What the pop-up dictionary can leave out, in the order it is shown. */
export const POPUP_PARTS = {
  word: 'The word in large letters',
  pitch: 'Reading and pitch',
  patterns: 'Names of the pitch patterns',
  buttons: 'Buttons at the top',
  others: 'Other words in the same place',
  form: 'Form of the word, such as past or potential',
  furigana: 'Furigana of this word',
  titles: 'Names of the dictionaries',
  tags: 'Tags, such as the kind of word',
  sentence: 'Buttons for the sentence, in books',
  status: 'Word status, at the bottom',
} as const
export type PopupPart = keyof typeof POPUP_PARTS

export const POPUP_RANGES: Record<string, [number, number]> = { popupCloseSec: [0.5, 10], popupText: [0.7, 1.8], popupWidth: [16, 48], popupHeight: [160, 1000], popupSolid: [0.6, 1] }

/** Everything about how it looks, as it is without any changes. */
export const POPUP_LOOK = { popupText: 1, popupWidth: 26, popupHeight: 480, popupSolid: 1, popupFont: '', popupCompact: false, popupStick: false, popupLayout: 'above', popupHide: [] } satisfies Partial<Settings>

/** Fonts that need no name from the user's computer. */
export const POPUP_FONTS: { value: string; label: string; css: string }[] = [
  { value: '', label: 'Yokuyo’s own, rounded', css: '' },
  { value: 'gothic', label: 'Gothic, plain', css: "'Noto Sans CJK JP', 'Noto Sans JP', 'Source Han Sans JP', 'Hiragino Sans', 'Yu Gothic', 'IPAexGothic', 'IPAPGothic', sans-serif" },
  { value: 'mincho', label: 'Mincho, as in books', css: "'Noto Serif CJK JP', 'Noto Serif JP', 'Source Han Serif JP', 'Hiragino Mincho ProN', 'Yu Mincho', 'IPAexMincho', 'IPAPMincho', serif" },
]
/** A font of the computer is kept as `own:` and its name, so that no name can be taken for one of the above. */
export const OWN_FONT = 'own:'
/** Undefined when there is nothing to change. Signs a font doesn't have come from Yokuyo's own. */
export function fontCss(font: string): string | undefined {
  if (font.startsWith(OWN_FONT)) return `"${font.slice(OWN_FONT.length).replace(/["\\\p{Cc}]/gu, '')}", var(--font)`
  return POPUP_FONTS.find((f) => f.value === font)?.css || undefined
}
export const isPopupFont = (v: unknown): v is string => typeof v === 'string' && v.length < 200 && (POPUP_FONTS.some((f) => f.value === v) || (v.startsWith(OWN_FONT) && v.length > OWN_FONT.length))
