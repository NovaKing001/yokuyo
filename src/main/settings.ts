import { DEFAULT_SETTINGS } from '@shared/defaults'
import { cleanKnownColors, cleanKnownNames } from '@shared/known'
import { cleanParts } from '@shared/parts'
import { cleanShortcuts } from '@shared/shortcuts'
import { isThemeChoice } from '@shared/themes'
import type { Settings } from '@shared/types'
import { readJson, writeJson } from './store'

type Dict = Record<string, unknown>
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v)

const OPTIONAL_STRINGS = ['micDeviceId', 'libraryDir', 'ytdlpPath', 'ffmpegPath', 'whisperPath', 'cookiesFromBrowser']
/** Shares of the full volume; the player refuses anything outside 0 to 1. */
const UNIT = ['volume', 'guideVolume', 'metronomeVolume']

const CHOICES: Record<string, string[]> = { bookDirection: ['vertical', 'horizontal'], bookFlow: ['pages', 'scroll'], bookFurigana: ['printed', 'all', 'unknown', 'point', 'none'] }
const RANGES: Record<string, [number, number]> = { bookSize: [14, 48], bookSpacing: [1.5, 3], bookMargin: [0, 1] }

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
      } else if (k === 'partsOff') {
        out[k] = cleanParts(v)
      } else if (k === 'knownLook') {
        if (['line', 'text', 'both'].includes(v as string)) out[k] = v
      } else if (k in CHOICES) {
        if (CHOICES[k].includes(v as string)) out[k] = v
      } else if (k in RANGES) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v))
      } else if (k === 'knownNames') {
        out[k] = cleanKnownNames(v)
      } else if (k === 'knownColors') {
        out[k] = cleanKnownColors(v)
      } else if (k === 'anki') {
        if (!isDict(v)) continue
        const anki = out.anki as Dict
        const base = defaults.anki as Dict
        for (const [ak, av] of Object.entries(v)) {
          // fieldMap and tags are replaced whole, or removed entries would come back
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
    this.value = mergeSettings(await readJson(this.file))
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
