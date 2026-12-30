/** Every keyboard shortcut of the app, in one list. A new one goes here, gets its action from `useShortcuts`,
 *  and then shows up by itself in Settings, in the list of its screen, and in tooltips (`shortcut="…"` on a button). */

export const SHORTCUT_SCREENS = ['studio', 'review', 'listen', 'speak', 'sounds', 'dictionary', 'playlist', 'watch', 'read'] as const
export type ShortcutScreen = (typeof SHORTCUT_SCREENS)[number]

export interface Shortcut {
  /** heading it stands under in Settings */
  group: string
  /** where it works. Two shortcuts may share a key as long as they share no screen */
  screens: ShortcutScreen[]
  label: string
  hint?: string
  /** written the way `keyOf` writes them: 'R', 'Space', '?', 'ArrowLeft', 'Ctrl+Shift+K', 'MouseBack' (see lib/mouse.ts). May be empty */
  keys: string[]
  /** goes on while the key is held down */
  repeat?: boolean
  /** Shift, Ctrl or Alt alone will do as well, for something that happens while it is held (see `holds`) */
  modifier?: boolean
}

const PRACTICE: ShortcutScreen[] = ['studio', 'review', 'speak', 'sounds']
const all = <T extends Record<string, Shortcut>>(list: T): { [K in keyof T]: Shortcut } => list

/** Where a word can be open that has a level. */
const LEVELS: ShortcutScreen[] = ['read', 'watch', 'studio']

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
  stop: { group: 'Everywhere you practice', screens: [...PRACTICE, 'listen', 'playlist', 'watch', 'read'], label: 'Stop, let go of the picked words, or go back', keys: ['Escape'] },

  loop: { group: 'Practice', screens: ['studio'], label: 'Loop this line or the picked words', keys: ['L'] },
  addToList: { group: 'Practice', screens: ['studio'], label: 'Put this line or the picked words into the loop playlist, or take them out', keys: ['P'] },
  slower: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Slower', keys: ['['] },
  faster: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Faster', keys: [']'] },
  louder: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Original louder', keys: ['ArrowUp'], repeat: true },
  quieter: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Original quieter', keys: ['ArrowDown'], repeat: true },
  mute: { group: 'Sound and speed', screens: ['studio', 'playlist', 'watch'], label: 'Mute the original', keys: ['M'] },
  metronome: { group: 'Practice', screens: ['studio'], label: 'Metronome on or off', keys: ['T'] },
  emulate: { group: 'Practice', screens: ['studio'], label: 'Emulate this voice, or the melody only', keys: ['V'] },
  byEar: { group: 'Practice', screens: ['studio'], label: 'Practice by ear: hide or show the text', keys: ['H'] },
  lookUp: { group: 'Practice', screens: ['studio'], label: 'Look up the picked words', keys: ['W'] },
  graph: { group: 'Practice', screens: ['studio'], label: 'Curve, or word by word', keys: ['G'] },
  edit: { group: 'Practice', screens: ['studio'], label: 'Edit this line', keys: ['E'] },
  split: { group: 'Practice', screens: ['studio'], label: 'Split this line, or split off the picked words', keys: ['X'] },
  focus: { group: 'Practice', screens: ['studio'], label: 'Only the stage', keys: ['F'] },
  list: { group: 'Everywhere you practice', screens: ['studio', 'watch', 'read'], label: 'List of shortcuts', keys: ['?'] },
  settings: { group: 'Everywhere you practice', screens: ['studio', 'watch', 'read'], label: 'Settings, without leaving the video or book', keys: ['Ctrl+,'] },

  watchPlay: { group: 'Watching', screens: ['watch'], label: 'Next way to play: straight through, each line, certain words, gaps', keys: ['O'] },
  ankiCard: { group: 'Watching', screens: ['watch', 'read'], label: 'Anki card for this line, or for the word that is open', keys: ['C'] },
  ankiCheck: { group: 'Anki and known words', screens: ['watch', 'studio', 'read'], label: 'Look at the Anki card before it is added', keys: ['Alt+C'] },
  ankiLine: { group: 'Anki and known words', screens: ['studio'], label: 'Anki card for this line, or for the word that is open', keys: ['Shift+C'] },
  known: { group: 'Anki and known words', screens: ['watch', 'studio', 'read'], label: 'I know the word under the pointer, or not anymore', keys: ['K'] },
  ankiAdd: { group: 'Watching', screens: ['watch'], label: 'Add this line to the last Anki card', keys: ['X'] },
  practiceLine: { group: 'Watching', screens: ['watch'], label: 'Practice this line', keys: ['P'] },
  loopLine: { group: 'Watching', screens: ['watch'], label: 'Loop this line in Practice', keys: ['L'] },
  subtitles: { group: 'Watching', screens: ['watch'], label: 'Subtitles on or off', keys: ['S'] },
  translation: { group: 'Watching', screens: ['watch'], label: 'Translation on or off', keys: ['T'] },
  signs: { group: 'Watching', screens: ['watch'], label: 'Signs and songs in their own look, on or off', keys: ['G'] },
  earlier: { group: 'Watching', screens: ['watch'], label: 'Subtitles a little earlier', keys: [','], repeat: true },
  later: { group: 'Watching', screens: ['watch'], label: 'Subtitles a little later', keys: ['.'], repeat: true },
  beginsHere: { group: 'Watching', screens: ['watch'], label: 'The nearest line begins right now', keys: ['B'] },
  lines: { group: 'Watching', screens: ['watch'], label: 'List of lines', keys: ['V'] },
  fullScreen: { group: 'Watching', screens: ['watch', 'read'], label: 'Full screen', keys: ['F'] },
  pointWord: { group: 'Pop-up dictionary', screens: ['watch', 'studio', 'review', 'dictionary', 'read'], label: 'Look up the word under the pointer', hint: 'While it is held, pointing at words opens them', keys: ['Shift'], modifier: true },
  wordNext: { group: 'Pop-up dictionary', screens: ['watch', 'studio', 'read'], label: 'Open the next word', hint: 'From the word that is open, or from the pointer', keys: ['Shift+ArrowRight'], repeat: true },
  wordBefore: { group: 'Pop-up dictionary', screens: ['watch', 'studio', 'read'], label: 'Open the word before', keys: ['Shift+ArrowLeft'], repeat: true },

  level0: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: not seen', keys: ['0'] },
  level1: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: new', keys: ['1'] },
  level2: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: learning', keys: ['2'] },
  level3: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: familiar', keys: ['3'] },
  level4: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: comfortable', keys: ['4'] },
  level5: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: known', keys: ['5'] },
  levelIgnored: { group: 'Anki and known words', screens: LEVELS, label: 'Word under the pointer: ignored', keys: ['I'] },

  wordFurigana: { group: 'Anki and known words', screens: ['read', 'watch'], label: 'Word under the pointer: furigana never, always, or as set', keys: ['J'] },

  pageLeft: { group: 'Reading', screens: ['read'], label: 'Turn the page to the left', hint: 'In vertical text that is the next page', keys: ['ArrowLeft'], repeat: true },
  pageRight: { group: 'Reading', screens: ['read'], label: 'Turn the page to the right', keys: ['ArrowRight'], repeat: true },
  pageNext: { group: 'Reading', screens: ['read'], label: 'Next page', keys: ['PageDown', 'ArrowDown'], repeat: true },
  pageBefore: { group: 'Reading', screens: ['read'], label: 'Previous page', keys: ['PageUp', 'ArrowUp'], repeat: true },
  hearSentence: { group: 'Reading', screens: ['read'], label: 'Hear the sentence', hint: 'The one with the open word, or the one under the pointer', keys: ['Space'] },
  practiceSentence: { group: 'Reading', screens: ['read'], label: 'Practice the sentence', keys: ['P'] },
  furigana: { group: 'Reading', screens: ['read'], label: 'Furigana on or off', keys: ['H'] },
  statuses: { group: 'Reading', screens: ['read'], label: 'Focused mode: hide or show word statuses', keys: ['G'] },
  bookmark: { group: 'Reading', screens: ['read'], label: 'Bookmark this page, or take the bookmark away', keys: ['B'] },
  contents: { group: 'Reading', screens: ['read'], label: 'Contents and bookmarks', keys: ['V'] },
  findInBook: { group: 'Reading', screens: ['read'], label: 'Search in the book', keys: ['/', 'Ctrl+F'] },
  markRest: { group: 'Reading', screens: ['read'], label: 'Mark the rest of this page', keys: ['Shift+K'] },
  undoMarks: { group: 'Reading', screens: ['read'], label: 'Undo the last marks', keys: ['Ctrl+Z'] },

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
