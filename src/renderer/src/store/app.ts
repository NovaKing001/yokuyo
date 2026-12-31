import { create } from 'zustand'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { pageOn } from '@shared/parts'
import { phraseWaiting } from '@/lib/rephrase'
import type { BookPlace } from '@shared/books'
import type { Dictionary, DictWord, Job, MediaItem, Settings, Speaker, ToolStatus, VoiceStatus, WhisperModelId, WhisperStatus } from '@shared/types'
import { message } from '@/lib/format'
import { helpWith } from '@/help/open'
import { applyTheme } from '@/lib/theme'

export type Route = { name: 'library' } | { name: 'review' } | { name: 'playlist' } | { name: 'dictionary'; /** open at this word */ word?: DictWord } | { name: 'sentences'; word: DictWord; back: Route } | { name: 'lessons' } | { name: 'say' } | { name: 'speakers' } | { name: 'progress' } | { name: 'books' } | { name: 'book'; id: string } | { name: 'read'; id: string; place?: BookPlace } | { name: 'help'; /** a file in docs/ */ page?: string; /** a heading on it */ at?: string; /** where Help was asked for */ back?: Route } | { name: 'settings'; section?: string } | { name: 'asbplayer' } | { name: 'studio'; mediaId: string; at?: number; /** starts to loop the line at `at` */ loop?: boolean; from?: 'asbplayer' | { name: 'read'; id: string; place?: BookPlace } } | { name: 'watch'; mediaId: string; at?: number } | { name: 'jellyfin'; /** opened from here before, the last one first */ path?: { id: string; title: string }[] }
interface ToastAction { label: string; run: () => void }
export interface Toast { id: number; text: string; tone: 'info' | 'good' | 'error'; action?: ToastAction; /** a second thing to do */ also?: ToastAction }

interface AppState {
  route: Route
  /** Settings on top of the video that is open, so that nobody has to leave it; null while they aren't */
  settingsOver: { section?: string } | null
  settings: Settings
  items: MediaItem[]
  jobs: Job[]
  /** the voices the learner follows */
  speakers: Speaker[]
  /** in the order they are shown, the English meanings that come with the app included */
  dictionaries: Dictionary[]
  /** the file that is being added */
  dictionaryAdding: { name: string; progress?: number; now?: string } | null
  tools: ToolStatus | null
  toolProgress: number | null | undefined
  whisper: WhisperStatus | null
  /** the model that is downloading; progress is undefined until its size is known */
  whisperLoading: { model: WhisperModelId; progress?: number } | null
  voice: VoiceStatus | null
  voiceLoading: { progress?: number } | null
  toasts: Toast[]
  /** subtitles whose lines are being cut into phrases */
  phrasing: { mediaId: string; progress: number } | null
  onboarding: boolean
  /** link pasted or dropped anywhere, picked up by the library */
  pendingLink: string | null
  /** with a video open, Settings come up on top of it */
  go(route: Route): void
  closeSettings(): void
  start(): Promise<void>
  set(patch: Partial<Settings>): Promise<void>
  /** `ms`: how long it stays, when the usual time is too short for it */
  toast(text: string, tone?: Toast['tone'], action?: ToastAction, also?: ToastAction, ms?: number): void
  dismissToast(id: number): void
  fail(e: unknown): void
  putItem(item: MediaItem): void
  /** asks for files when it isn't given any */
  addDictionaries(paths?: string[]): Promise<void>
  refreshTools(): Promise<void>
  refreshWhisper(): Promise<void>
  refreshVoice(): Promise<void>
}

let toastId = 0

export const useApp = create<AppState>((set, get) => ({
  route: { name: 'library' },
  settingsOver: null,
  settings: DEFAULT_SETTINGS,
  items: [],
  jobs: [],
  speakers: [],
  dictionaries: [],
  dictionaryAdding: null,
  tools: null,
  toolProgress: null,
  whisper: null,
  whisperLoading: null,
  voice: null,
  voiceLoading: null,
  toasts: [],
  phrasing: null,
  onboarding: false,
  pendingLink: null,

  // An old message may still lead to a part that is off by now.
  go(route) {
    const now = get().route.name
    if (route.name === 'settings' && (now === 'studio' || now === 'watch' || now === 'read')) return set({ settingsOver: { section: route.section } })
    set({ route: pageOn(get().settings, route.name) ? route : { name: 'library' }, settingsOver: null })
  },
  closeSettings: () => set({ settingsOver: null, ...(pageOn(get().settings, get().route.name) ? {} : { route: { name: 'library' } }) }),

  async start() {
    const api = window.yokuyo
    const [settings, items, jobs, speakers, dictionaries] = await Promise.all([api.settings.get(), api.library.list(), api.jobs.list(), api.speakers.list(), api.dictionaries.list()])
    set({ settings, items, jobs, speakers, dictionaries, onboarding: !settings.onboarded })
    api.library.onChange((next) => { set({ items: next }); phraseWaiting(next) })
    phraseWaiting(items)
    api.speakers.onChange((next) => set({ speakers: next }))
    api.dictionaries.onChange((next) => set({ dictionaries: next }))
    api.dictionaries.onProgress(({ name, progress, now }) => set({ dictionaryAdding: name ? { name, progress, now } : null }))
    api.jobs.onChange((next) => {
      const before = new Map(get().jobs.map((j) => [j.id, j.stage]))
      set({ jobs: next })
      for (const j of next) {
        if (j.stage === 'done' && before.has(j.id) && before.get(j.id) !== 'done' && get().route.name !== 'studio' && !(j.kind === 'jellyfin' && get().route.name === 'watch')) {
          const mediaId = j.mediaId
          get().toast(j.kind === 'transcribe' ? `Whisper is done with “${j.title}”` : `“${j.title}” is ready`, 'good', mediaId && get().route.name !== 'watch' ? { label: 'Practice', run: () => get().go({ name: 'studio', mediaId }) } : undefined)
        }
      }
    })
    api.tools.onProgress((p) => set({ toolProgress: p.progress }))
    api.whisper.onProgress(({ model, progress, done }) => {
      set({ whisperLoading: done ? null : { model, progress } })
      if (done) void get().refreshWhisper()
    })
    api.voice.onProgress(({ progress, done }) => {
      set({ voiceLoading: done ? null : { progress } })
      if (done) void get().refreshVoice()
    })
    void get().refreshTools()
    void get().refreshWhisper()
  },

  async set(patch) {
    const before = get().settings
    // Show the change at once; the main process has the last word.
    set({ settings: { ...before, ...patch } })
    // With Settings on top, the page behind them stays until they are closed: the switch may be turned back on.
    if (!get().settingsOver && !pageOn(get().settings, get().route.name)) set({ route: { name: 'library' } })
    if (patch.theme) applyTheme(patch.theme)
    try {
      const saved = await window.yokuyo.settings.set(patch)
      // Only take over the keys of this patch: a later change may already be on screen.
      const now = get().settings
      const merged: Settings = { ...now }
      for (const k of Object.keys(patch) as (keyof Settings)[]) if (Object.is(now[k], patch[k])) Object.assign(merged, { [k]: saved[k] })
      set({ settings: merged })
    } catch (e) {
      // Take back only what this change was about.
      const now = get().settings
      const undone: Settings = { ...now }
      for (const k of Object.keys(patch) as (keyof Settings)[]) if (Object.is(now[k], patch[k])) Object.assign(undone, { [k]: before[k] })
      set({ settings: undone })
      if (patch.theme) applyTheme(before.theme)
      get().fail(e)
    }
  },

  toast(text, tone = 'info', action, also, ms) {
    const id = ++toastId
    set({ toasts: [...get().toasts.filter((t) => t.text !== text).slice(-2), { id, text, tone, action, also }] })
    setTimeout(() => get().dismissToast(id), ms ?? (tone === 'error' || action || also ? 12000 : 6000))
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  fail(e) {
    const text = message(e)
    get().toast(text, 'error')
    // Said at once; the way to the help follows when there is some.
    helpWith(text).then((run) => { if (run && !get().onboarding) set({ toasts: get().toasts.map((t) => (t.text === text && t.tone === 'error' && !t.action ? { ...t, action: { label: 'Help', run } } : t)) }) }, () => {})
  },
  putItem: (item) => set({ items: get().items.map((i) => (i.id === item.id ? item : i)) }),
  async addDictionaries(paths) {
    try {
      const done = await window.yokuyo.dictionaries.add(paths)
      if (!done) return
      for (const f of done.failed) get().toast(`${f.name}: ${f.error}`, 'error')
      const { added, same = 0, replaced = 0, unusable = [] } = done
      const rest = [replaced && `${replaced} took the place of an older edition.`, same && `${same} ${same === 1 ? 'was' : 'were'} there already.`, unusable.length && `${unusable.length === 1 ? `“${unusable[0]}” was left out, because it has` : `${unusable.length} were left out, because they have`} no words, only something like single kanji.`].filter(Boolean).join(' ')
      const ready = added.length === 1 ? `“${added[0].title}” is ready` : added.length ? `${added.length} dictionaries are ready` : ''
      if (!added.length && !rest) return
      const look = get().onboarding || get().route.name === 'dictionary' || !pageOn(get().settings, 'dictionary') ? undefined : { label: 'Look up a word', run: () => get().go({ name: 'dictionary' }) }
      // Many at once can be more than somebody wanted. What replaced an older edition can't be brought back, so then there is no way back at all.
      const undo = added.length > 1 && !replaced ? { label: 'Undo', run: () => void (async () => { for (const d of added) set({ dictionaries: await window.yokuyo.dictionaries.remove(d.id) }) })().catch(get().fail) } : undefined
      get().toast(added.length === 1 && !same && !unusable.length ? ready : [ready && rest ? `${ready}.` : ready, rest].filter(Boolean).join(' '), added.length ? 'good' : 'info', added.length ? (look ?? undo) : undefined, look ? undo : undefined, rest || undo ? 20_000 : undefined)
    } catch (e) { get().fail(e) }
  },
  async refreshWhisper() {
    try {
      set({ whisper: await window.yokuyo.whisper.status() })
    } catch { /* features that need it stay hidden */ }
  },
  async refreshVoice() {
    try {
      set({ voice: await window.yokuyo.voice.status() })
    } catch { /* the page keeps saying that it is checking */ }
  },
  async refreshTools() {
    try {
      set({ tools: await window.yokuyo.tools.status() })
    } catch { /* the settings page shows "could not check" */ }
  },
}))
