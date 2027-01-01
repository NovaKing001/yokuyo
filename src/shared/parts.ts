import type { ShortcutId, ShortcutScreen } from './shortcuts'
import type { Settings } from './types'

/** The parts of the app that can be switched off, in one list. A new one goes here and then has its switch in Settings.
 *  A part with a page has the name of its route. What is off is not in the menu, its code isn't loaded, nothing of it runs,
 *  and nothing leads to it. What it saved stays. The library, practice and Settings are not in the list: they are always there. */
export interface Part {
  name: string
  /** what is gone without it */
  about: string
  /** the setting that switches it, for parts that had one before there was this list. The others go by `partsOff` */
  setting?: 'playlist' | 'watchMode' | 'popupDictionary' | 'jellyfin'
  /** where only its shortcuts work. Saying words is also used outside the lessons, so 'speak' belongs to no part */
  screens?: ShortcutScreen[]
  /** its shortcuts on other screens */
  shortcuts?: ShortcutId[]
}
const all = <T extends Record<string, Part>>(list: T): { [K in keyof T]: Part } => list

export const PARTS = all({
  review: { name: 'Review', about: 'Brings back the words that went badly, and the ones you saved, after a few days.', screens: ['review'] },
  books: { name: 'Books', about: 'Read books and other texts, with your word statuses and the pop-up dictionary.', screens: ['read'] },
  playlist: { name: 'Loops', about: 'A list of lines that loop one after the other.', setting: 'playlist', screens: ['playlist'], shortcuts: ['addToList'] },
  dictionary: { name: 'Dictionary', about: 'The page for looking up any word. You can still look up the words of a line in Practice.', screens: ['dictionary'] },
  lessons: { name: 'Lessons', about: 'Ear training for pitch and for long and short sounds.', screens: ['listen'] },
  sounds: { name: 'Sounds', about: 'How each sound of Japanese is made, with words to say.', screens: ['sounds'] },
  say: { name: 'Say anything', about: 'A synthetic voice says the sentences you type, for you to practice.' },
  speakers: { name: 'Speakers', about: 'Follow one person across several videos and compare your voice with theirs.' },
  progress: { name: 'Progress', about: 'Your daily goal, your scores and your old recordings.' },
  watch: { name: 'Watch', about: 'A big picture with subtitles you can look words up in.', setting: 'watchMode', screens: ['watch'] },
  popup: { name: 'Pop-up dictionary', about: 'A small window with the meaning and pitch of the word you point at.', setting: 'popupDictionary', shortcuts: ['pointWord'] },
  jellyfin: { name: 'Jellyfin', about: 'Watch from your own Jellyfin server.', setting: 'jellyfin' },
  jimaku: { name: 'Jimaku', about: 'Finds Japanese subtitles for anime and Japanese dramas on jimaku.cc.' },
  asbplayer: { name: 'asbplayer', about: 'Practice lines from the video you are watching in your browser. Off also ends the connection.' },
  github: { name: 'GitHub button', about: 'At the top right, to open Yokuyo’s page, report a problem or suggest a feature.' },
  help: { name: 'Help', about: 'The help pages, and the Help button on error messages.' },
})
export type PartId = keyof typeof PARTS
export const PART_IDS = Object.keys(PARTS) as PartId[]

export const partOn = (s: Settings, id: PartId): boolean => {
  const { setting } = PARTS[id]
  return setting ? s[setting] : !s.partsOff.includes(id)
}
/** The change to the settings that switches a part. */
export const switchPart = (s: Settings, id: PartId, on: boolean): Partial<Settings> => {
  const { setting } = PARTS[id]
  return setting ? { [setting]: on } : { partsOff: [...s.partsOff.filter((p) => p !== id), ...(on ? [] : [id])] }
}
/** Whether there is a way to a page. The sounds are a tab of the lessons and do without the rest of them. */
export const pageOn = (s: Settings, route: string): boolean =>
  route === 'book' || route === 'read' ? partOn(s, 'books') : route === 'lessons' ? partOn(s, 'lessons') || partOn(s, 'sounds') : !Object.hasOwn(PARTS, route) || partOn(s, route as PartId)

/** The pages behind “Practice” in the menu, in order. */
const PRACTICE_PAGES = ['review', 'playlist', 'lessons', 'say', 'speakers'] as const
export type PracticePage = (typeof PRACTICE_PAGES)[number]
export const practicePages = (s: Settings): PracticePage[] => PRACTICE_PAGES.filter((p) => pageOn(s, p))

/** What somebody can say on the welcome page that they want to do. A part belongs to each want that uses it, and goes when none of them is left.
 *  The parts that aren't here help with all of them, and only their own switch turns them off. */
export const WANTS = {
  watch: ['watch', 'jellyfin', 'jimaku'],
  read: ['books'],
  speak: ['review', 'playlist', 'lessons', 'sounds', 'say', 'speakers', 'progress', 'jimaku', 'asbplayer'],
} as const satisfies Record<string, readonly PartId[]>
export type Want = keyof typeof WANTS
export const WANT_IDS = Object.keys(WANTS) as Want[]
/** What the parts that are on are for. Jimaku alone says nothing, because two wants share it. */
export const wantsOf = (s: Settings): Want[] =>
  WANT_IDS.filter((w) => (w === 'speak' ? WANTS.speak.some((id) => id !== 'jimaku' && partOn(s, id)) : partOn(s, WANTS[w][0])))
/** The change to the settings that follows from other wants. Only parts of a want that comes or goes are touched, so a part that was
 *  turned off by itself stays off. One that comes back gets its parts as they were in `before`, or all of them if it had none then.
 *  Jellyfin only comes on with its own sign-in. */
export const changeWants = (s: Settings, from: readonly Want[], to: readonly Want[], before: Settings): Partial<Settings> => {
  let now = s
  const turn = (id: PartId, on: boolean) => { if (partOn(now, id) !== on) now = { ...now, ...switchPart(now, id, on) } }
  for (const w of WANT_IDS) {
    if (from.includes(w) === to.includes(w)) continue
    const had = wantsOf(before).includes(w)
    for (const id of WANTS[w]) {
      if (to.includes(w)) { if (had ? partOn(before, id) : id !== 'jellyfin') turn(id, true) }
      else if (!to.some((other) => (WANTS[other] as readonly PartId[]).includes(id))) turn(id, false)
    }
  }
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => s[k as keyof Settings] !== v))
}

/** Whatever a settings file holds, made safe. Only what is off is kept, so a part that a later version brings is on.
 *  Names this version doesn't know are kept for the one that does. */
export const cleanParts = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((p): p is string => typeof p === 'string' && p.length > 0 && p.length < 40))].slice(0, 100) : []
