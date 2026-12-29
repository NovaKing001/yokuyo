import type { KnownLevel } from './types'

/** From the least to the best known. asbplayer's numbers, so its export can be read as it is; the names are our own. */
export const KNOWN_LEVELS: { level: KnownLevel; name: string; /** when a word gets there by itself */ about: string }[] = [
  { level: 0, name: 'Not seen', about: 'Not marked anywhere, and on none of your cards' },
  { level: 1, name: 'New', about: 'Met, but not learned yet. In Anki: a new card' },
  { level: 2, name: 'Learning', about: 'In Anki: still in the learning steps' },
  { level: 3, name: 'Familiar', about: 'In Anki: comes back within 10 days' },
  { level: 4, name: 'Comfortable', about: 'In Anki: comes back after 11 to 20 days' },
  { level: 5, name: 'Known', about: 'In Anki: comes back after 21 days or more' },
  { level: -1, name: 'Ignored', about: 'Never marked, for names and the like' },
]
const LONGEST = 24

/** Only the names the user changed, by level. */
export type KnownNames = Record<string, string>
export const knownName = (names: KnownNames, level: KnownLevel): string => (Object.hasOwn(names, level) ? names[level] : KNOWN_LEVELS.find((l) => l.level === level)!.name)
/** Whatever a settings file holds, made safe. A name that is empty or the usual one is no change. */
export function cleanKnownNames(v: unknown): KnownNames {
  if (typeof v !== 'object' || v === null) return {}
  return Object.fromEntries(KNOWN_LEVELS.flatMap(({ level, name }) => {
    const own = (v as Record<string, unknown>)[level]
    const text = typeof own === 'string' ? own.trim().slice(0, LONGEST) : ''
    return text && text !== name ? [[String(level), text]] : []
  }))
}

/** Only the colors the user changed, by level: "#rrggbb". Ignored words are never marked, so they have none. */
export type KnownColors = Record<string, string>
export function cleanKnownColors(v: unknown): KnownColors {
  if (typeof v !== 'object' || v === null) return {}
  return Object.fromEntries(KNOWN_LEVELS.flatMap(({ level }) => {
    const own = (v as Record<string, unknown>)[level]
    return level >= 0 && typeof own === 'string' && /^#[0-9a-f]{6}$/i.test(own) ? [[String(level), own.toLowerCase()]] : []
  }))
}
