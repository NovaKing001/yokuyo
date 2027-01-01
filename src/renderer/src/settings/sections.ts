/** The sections of the Settings page, in groups by what they are for: what they are opened by, and what they are called. The help pages link to them by name. */
export const SETTINGS_GROUPS = [
  ['Practice', [['microphone', 'Microphone'], ['grading', 'Grading'], ['practice', 'Practice'], ['loops', 'Loops'], ['voice', 'Synthetic voice']]],
  ['Watch and read', [['watching', 'Watching'], ['books', 'Books'], ['jellyfin', 'Jellyfin'], ['jimaku', 'Jimaku'], ['whisper', 'Whisper'], ['downloads', 'Downloads']]],
  ['Words', [['popup', 'Pop-up dictionary'], ['known', 'Known words'], ['furigana', 'Furigana'], ['dictionaries', 'Dictionaries'], ['anki', 'Anki']]],
  ['Yokuyo', [['look', 'Look'], ['shortcuts', 'Shortcuts'], ['parts', 'Parts of Yokuyo'], ['memory', 'Memory'], ['css', 'Custom CSS'], ['updates', 'About and updates']]],
] as const
export type SectionId = (typeof SETTINGS_GROUPS)[number][1][number][0]
export const SETTINGS_SECTIONS: readonly (readonly [SectionId, string])[] = SETTINGS_GROUPS.flatMap(([, list]): readonly (readonly [SectionId, string])[] => list)
