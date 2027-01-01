import { DEFAULT_SETTINGS } from '@shared/defaults'
import { cleanFuriganaLevels, cleanFuriganaWords } from '@shared/furigana'
import { cleanKnownColors, cleanKnownNames } from '@shared/known'
import { cleanParts } from '@shared/parts'
import { POPUP_RANGES, isPopupFont } from '@shared/popup'
import { cleanShortcuts } from '@shared/shortcuts'
import { isThemeChoice } from '@shared/themes'
import type { Settings } from '@shared/types'
import { templatesFrom } from './anki-fields'
import { readJson, writeJson } from './store'

type Dict = Record<string, unknown>
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v)

const OPTIONAL_STRINGS = ['micDeviceId', 'libraryDir', 'ytdlpPath', 'ffmpegPath', 'whisperPath', 'cookiesFromBrowser']
/** Shares of the full volume; the player refuses anything outside 0 to 1. */
const UNIT = ['volume', 'guideVolume', 'metronomeVolume']

const CHOICES: Record<string, string[]> = { cardPicture: ['both', 'video', 'word', 'none'], pictureSize: ['small', 'wide'], popupLayout: ['above', 'under', 'full'], watchSigns: ['off', 'signs', 'all'], bookDirection: ['vertical', 'horizontal'], bookFlow: ['pages', 'scroll'], bookFurigana: ['printed', 'all', 'unknown', 'point', 'none'], bookPage: ['full', 'words', 'phrases', 'sentences', 'paragraphs'], bookFont: ['round', 'mincho', 'gothic', 'own'], bookFoot: ['book', 'chapter', 'none'] }
const RANGES: Record<string, [number, number]> = { bookSize: [14, 48], bookSpacing: [1.5, 3], bookMargin: [0, 1], bookLetters: [0, 0.3], bookRuby: [0.35, 0.7], bookParaSpace: [0, 2], bookLine: [10, 80], ...POPUP_RANGES }
/** Whole numbers: how much of something a page holds. */
const COUNTS: Record<string, [number, number]> = { bookWords: [1, 1000], bookPhrases: [1, 100], bookSentences: [1, 50], bookParagraphs: [1, 20], watchStopWords: [0, 5], cardStatus: [0, 5] }
const LONGEST_FIELD = 20_000
const LONGEST: Record<string, number> = { cardDictionary: 200, pictureSuffix: 60, bookFontName: 100, bookCss: 100_000 }

/** Defaults filled in, wrong types replaced by the default, empty optional strings dropped. */
export function mergeSettings(...layers: unknown[]): Settings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Dict
  const defaults = DEFAULT_SETTINGS as unknown as Dict
  for (const layer of layers) {
    if (!isDict(layer)) continue
    for (const [k, v] of Object.entries(layer)) {
      if (OPTIONAL_STRINGS.includes(k)) {
        if (typeof v === 'string' && v.trim()) out[k] = v
        else delete out[k]
      } else if (k === 'theme') {
        if (isThemeChoice(v)) out[k] = v
      } else if (k === 'shortcuts') {
        // replaced whole, or a shortcut that went back to its default would keep the old key
        out[k] = cleanShortcuts(v)
      } else if (k === 'popupFont') {
        if (isPopupFont(v)) out[k] = v
      } else if (k === 'partsOff' || k === 'popupHide') {
        out[k] = cleanParts(v)
      } else if (k === 'knownLook') {
        if (['line', 'text', 'both'].includes(v as string)) out[k] = v
      } else if (k === 'bookTheme') {
        if (v === '' || isThemeChoice(v)) out[k] = v
      } else if (k in COUNTS) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(COUNTS[k][1], Math.max(COUNTS[k][0], Math.round(v)))
      } else if (k in LONGEST) {
        if (typeof v === 'string') out[k] = v.slice(0, LONGEST[k])
      } else if (k in CHOICES) {
        if (CHOICES[k].includes(v as string)) out[k] = v
      } else if (k in RANGES) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v))
      } else if (k === 'furiganaLevels' || k === 'watchStopLevels' || k === 'cardLevels') {
        if (Array.isArray(v)) out[k] = cleanFuriganaLevels(v)
      } else if (k === 'furiganaWords') {
        out[k] = cleanFuriganaWords(v)
      } else if (k === 'knownNames') {
        out[k] = cleanKnownNames(v)
      } else if (k === 'knownColors') {
        out[k] = cleanKnownColors(v)
      } else if (k === 'spokenColor') {
        if (v === '' || (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v))) out[k] = v
      } else if (k === 'anki') {
        if (!isDict(v)) continue
        const anki = out.anki as Dict
        const base = defaults.anki as Dict
        // Until 1.14.2 a field could only hold one thing from a list.
        if (isDict(v.fieldMap) && !isDict(v.fields)) anki.fields = templatesFrom(v.fieldMap)
        for (const [ak, av] of Object.entries(v)) {
          if (ak === 'fields') {
            if (isDict(av)) anki.fields = Object.fromEntries(Object.entries(av).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]).map(([f, t]) => [f, t.slice(0, LONGEST_FIELD)]))
            continue
          }
          // tags are replaced whole, like the fields, or removed entries would come back
          if (ak in base && typeof av === typeof base[ak] && Array.isArray(av) === Array.isArray(base[ak]) && av !== null) anki[ak] = av
        }
      } else if (k === 'asbplayerPort') {
        if (Number.isInteger(v) && (v as number) >= 1024 && (v as number) <= 65535) out[k] = v
      } else if (k in defaults && typeof v === typeof defaults[k] && !(typeof v === 'number' && !Number.isFinite(v))) out[k] = UNIT.includes(k) ? Math.min(1, Math.max(0, v as number)) : v
    }
  }
  return out as unknown as Settings
}

export class SettingsStore {
  private value: Settings = mergeSettings()
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    const saved = await readJson<unknown>(this.file)
    // Up to 1.13 one switch counted for Watch and Practice.
    this.value = mergeSettings(isDict(saved) ? { watchFurigana: saved.showFurigana, ...saved } : saved)
  }
  get(): Settings {
    return this.value
  }
  async set(patch: Partial<Settings>): Promise<Settings> {
    this.value = mergeSettings(this.value, patch)
    await writeJson(this.file, this.value)
    return this.value
  }
}
