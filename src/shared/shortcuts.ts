/** Every keyboard shortcut of the app, in one list. A new one goes here, gets its action from `useShortcuts`,
 *  and then shows up by itself in Settings, in the list of its screen, and in tooltips (`shortcut="…"` on a button). */

export const SHORTCUT_SCREENS = ['studio', 'review', 'listen', 'speak', 'sounds', 'dictionary', 'playlist', 'watch'] as const
export type ShortcutScreen = (typeof SHORTCUT_SCREENS)[number]

export interface Shortcut {
  /** heading it stands under in Settings */
  group: string
  /** where it works. Two shortcuts may share a key as long as they share no screen */
  screens: ShortcutScreen[]
  label: string
  hint?: string
  /** written the way `keyOf` writes them: 'R', 'Space', '?', 'ArrowLeft', 'Ctrl+Shift+K'. May be empty */
  keys: string[]
  /** goes on while the key is held down */
  repeat?: boolean
  /** Shift, Ctrl or Alt alone will do as well, for something that happens while it is held (see `holds`) */
  modifier?: boolean
}

const PRACTICE: ShortcutScreen[] = ['studio', 'review', 'speak', 'sounds']
const all = <T extends Record<string, Shortcut>>(list: T): { [K in keyof T]: Shortcut } => list

export const SHORTCUTS = all({
  play: { group: 'Everywhere you practice', screens: [...PRACTICE, 'listen', 'playlist', 'watch'], label: 'Play or pause', hint: 'In the review, lessons and sounds: say or hear the word', keys: ['Space'] },
  main: { group: 'Everywhere you practice', screens: [...PRACTICE, 'listen', 'playlist'], label: 'Practice or loop, stop, or try again', keys: ['R'] },
  original: { group: 'Everywhere you practice', screens: [...PRACTICE, 'watch'], label: 'Hear the original', keys: ['A'] },
  yours: { group: 'Everywhere you practice', screens: PRACTICE, label: 'Hear yours', keys: ['S'] },
  corrected: { group: 'Everywhere you practice', screens: ['studio', 'review'], label: 'Hear yours with the pitch corrected', keys: ['C'] },
  both: { group: 'Everywhere you practice', screens: ['studio', 'review'], label: 'Hear both, back to back', keys: ['D'] },
  next: { group: 'Everywhere you practice', screens: PRACTICE, label: 'Practice the next line or word', keys: ['N'] },
  goOn: { group: 'Everywhere you practice', screens: ['review', 'listen', 'speak'], label: 'Go on, once you have answered', keys: ['Enter'] },
  back: { group: 'Everywhere you practice', screens: ['studio', 'sounds', 'playlist', 'watch'], label: 'Previous line or sound', keys: ['ArrowLeft'], repeat: true },
  forward: { group: 'Everywhere you practice', screens: ['studio', 'sounds', 'playlist', 'watch'], label: 'Next line or sound', keys: ['ArrowRight'], repeat: true },
  stop: { group: 'Everywhere you practice', screens: [...PRACTICE, 'listen', 'playlist', 'watch'], label: 'Stop, let go of the picked words, or go back', keys: ['Escape'] },

  loop: { group: 'Studio', screens: ['studio'], label: 'Loop this line or the picked words', keys: ['L'] },
  addToList: { group: 'Studio', screens: ['studio'], label: 'Put this line or the picked words into the loop playlist, or take them out', keys: ['P'] },
  slower: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Slower', keys: ['['] },
  faster: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Faster', keys: [']'] },
  louder: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Original louder', keys: ['ArrowUp'], repeat: true },
  quieter: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Original quieter', keys: ['ArrowDown'], repeat: true },
  mute: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Mute the original', keys: ['M'] },
  metronome: { group: 'Studio', screens: ['studio'], label: 'Metronome on or off', keys: ['T'] },
  emulate: { group: 'Studio', screens: ['studio'], label: 'Emulate this voice, or the melody only', keys: ['V'] },
  byEar: { group: 'Studio', screens: ['studio'], label: 'Practice by ear: hide or show the text', keys: ['H'] },
  lookUp: { group: 'Studio', screens: ['studio'], label: 'Look up the picked words', keys: ['W'] },
  graph: { group: 'Studio', screens: ['studio'], label: 'Curve, or word by word', keys: ['G'] },
  edit: { group: 'Studio', screens: ['studio'], label: 'Edit this line', keys: ['E'] },
  split: { group: 'Studio', screens: ['studio'], label: 'Split this line, or split off the picked words', keys: ['X'] },
  focus: { group: 'Studio', screens: ['studio'], label: 'Only the stage', keys: ['F'] },
  list: { group: 'Everywhere you practice', screens: ['studio', 'watch'], label: 'List of shortcuts', keys: ['?'] },
  settings: { group: 'Everywhere you practice', screens: ['studio', 'watch'], label: 'Settings, without leaving the video', keys: ['Ctrl+,'] },

  watchPlay: { group: 'Watching', screens: ['watch'], label: 'Straight through, stop after each line, or skip the gaps', keys: ['O'] },
  ankiCard: { group: 'Watching', screens: ['watch'], label: 'Anki card for this line, or for the word that is open', keys: ['C'] },
  ankiCheck: { group: 'Anki and known words', screens: ['watch', 'studio'], label: 'Look at the Anki card before it is added', keys: ['Alt+C'] },
  ankiLine: { group: 'Anki and known words', screens: ['studio'], label: 'Anki card for this line, or for the word that is open', keys: ['Shift+C'] },
  known: { group: 'Anki and known words', screens: ['watch', 'studio'], label: 'I know the open word, or not anymore', keys: ['K'] },
  ankiAdd: { group: 'Watching', screens: ['watch'], label: 'Add this line to the last Anki card', keys: ['X'] },
  practiceLine: { group: 'Watching', screens: ['watch'], label: 'Practice this line', keys: ['P'] },
  loopLine: { group: 'Watching', screens: ['watch'], label: 'Loop this line in Practice', keys: ['L'] },
  subtitles: { group: 'Watching', screens: ['watch'], label: 'Subtitles on or off', keys: ['S'] },
  translation: { group: 'Watching', screens: ['watch'], label: 'Translation on or off', keys: ['T'] },
  earlier: { group: 'Watching', screens: ['watch'], label: 'Subtitles a little earlier', keys: [','], repeat: true },
  later: { group: 'Watching', screens: ['watch'], label: 'Subtitles a little later', keys: ['.'], repeat: true },
  beginsHere: { group: 'Watching', screens: ['watch'], label: 'The nearest line begins right now', keys: ['B'] },
  lines: { group: 'Watching', screens: ['watch'], label: 'List of lines', keys: ['V'] },
  fullScreen: { group: 'Watching', screens: ['watch'], label: 'Full screen', keys: ['F'] },
  pointWord: { group: 'Pop-up dictionary', screens: ['watch', 'studio', 'review', 'dictionary'], label: 'Look up the word under the pointer', hint: 'While it is held, pointing at words opens them', keys: ['Shift'], modifier: true },

  answer1: { group: 'Lessons and sounds', screens: ['listen'], label: 'First answer', keys: ['1'] },
  answer2: { group: 'Lessons and sounds', screens: ['listen'], label: 'Second answer', keys: ['2'] },
  answer3: { group: 'Lessons and sounds', screens: ['listen'], label: 'Third answer', keys: ['3'] },
  answer4: { group: 'Lessons and sounds', screens: ['listen'], label: 'Fourth answer', keys: ['4'] },
  kana: { group: 'Lessons and sounds', screens: ['sounds'], label: 'Hear only the kana', keys: ['K'] },
  mouth: { group: 'Lessons and sounds', screens: ['sounds'], label: 'Show the mouth moving', keys: ['M'] },

  search: { group: 'Dictionary', screens: ['dictionary'], label: 'Go to the search box', keys: ['/'] },
})
export type ShortcutId = keyof typeof SHORTCUTS
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[]

/** Only what the user changed: the keys of a shortcut, all of them, or [] for none. */
export type CustomShortcuts = Record<string, string[]>

/** Whatever a settings file holds, made safe. Names this version doesn't know are kept for the one that does. */
export function cleanShortcuts(v: unknown): CustomShortcuts {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v)
    .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
    .map(([id, keys]) => [id, [...new Set(keys.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 40))].slice(0, 4)]))
}

const own = (custom: CustomShortcuts, id: string): string[] | undefined => (Object.hasOwn(custom, id) ? custom[id] : undefined)
const meet = (a: ShortcutId, b: ShortcutId) => a !== b && SHORTCUTS[a].screens.some((s) => SHORTCUTS[b].screens.includes(s))
const same = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i])

/** The keys that count now. A default steps aside for a key the user gave to something else, also when a later
 *  version brings a new shortcut whose key was already taken. */
export function shortcutKeys(custom: CustomShortcuts): Record<ShortcutId, string[]> {
  return Object.fromEntries(SHORTCUT_IDS.map((id) => [id, own(custom, id)
    ?? SHORTCUTS[id].keys.filter((k) => !SHORTCUT_IDS.some((other) => meet(id, other) && own(custom, other)?.includes(k)))])) as Record<ShortcutId, string[]>
}

/** What a key already does somewhere this shortcut works too. */
export const shortcutUsing = (custom: CustomShortcuts, id: ShortcutId, key: string): ShortcutId | undefined => {
  const now = shortcutKeys(custom)
  return SHORTCUT_IDS.find((other) => meet(id, other) && now[other].includes(key))
}

/** Gives a shortcut these keys and takes them away from whatever they would clash with. */
export function setShortcut(custom: CustomShortcuts, id: ShortcutId, keys: string[]): CustomShortcuts {
  const out = { ...custom, [id]: [...new Set(keys)] }
  for (const other of SHORTCUT_IDS) {
    const theirs = own(out, other)
    if (theirs && meet(id, other)) out[other] = theirs.filter((k) => !keys.includes(k))
  }
  for (const x of SHORTCUT_IDS) if (own(out, x) && same(out[x], SHORTCUTS[x].keys)) delete out[x]
  return out
}
