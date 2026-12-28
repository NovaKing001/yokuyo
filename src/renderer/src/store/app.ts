import { create } from 'zustand'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { Job, MediaItem, Settings, Speaker, ToolStatus, VoiceStatus, WhisperModelId, WhisperStatus } from '@shared/types'
import { message } from '@/lib/format'
import { applyTheme } from '@/lib/theme'

export type Route = { name: 'library' } | { name: 'review' } | { name: 'dictionary' } | { name: 'lessons' } | { name: 'say' } | { name: 'speakers' } | { name: 'progress' } | { name: 'settings'; section?: string } | { name: 'studio'; mediaId: string; at?: number }
export interface Toast { id: number; text: string; tone: 'info' | 'good' | 'error'; action?: { label: string; run: () => void } }

interface AppState {
  route: Route
  settings: Settings
  items: MediaItem[]
  jobs: Job[]
  /** the voices the learner follows */
  speakers: Speaker[]
  tools: ToolStatus | null
  toolProgress: number | null | undefined
  whisper: WhisperStatus | null
  /** the model that is downloading; progress is undefined until its size is known */
  whisperLoading: { model: WhisperModelId; progress?: number } | null
  voice: VoiceStatus | null
  voiceLoading: { progress?: number } | null
  toasts: Toast[]
  onboarding: boolean
  /** link pasted or dropped anywhere, picked up by the library */
  pendingLink: string | null
  go(route: Route): void
  start(): Promise<void>
  set(patch: Partial<Settings>): Promise<void>
  toast(text: string, tone?: Toast['tone'], action?: Toast['action']): void
  dismissToast(id: number): void
  fail(e: unknown): void
  putItem(item: MediaItem): void
  refreshTools(): Promise<void>
  refreshWhisper(): Promise<void>
  refreshVoice(): Promise<void>
}

let toastId = 0

export const useApp = create<AppState>((set, get) => ({
  route: { name: 'library' },
  settings: DEFAULT_SETTINGS,
  items: [],
  jobs: [],
  speakers: [],
  tools: null,
  toolProgress: null,
  whisper: null,
  whisperLoading: null,
  voice: null,
  voiceLoading: null,
  toasts: [],
  onboarding: false,
  pendingLink: null,

  go: (route) => set({ route }),

  async start() {
    const api = window.yokuyo
    const [settings, items, jobs, speakers] = await Promise.all([api.settings.get(), api.library.list(), api.jobs.list(), api.speakers.list()])
    set({ settings, items, jobs, speakers, onboarding: !settings.onboarded })
    api.library.onChange((next) => set({ items: next }))
    api.speakers.onChange((next) => set({ speakers: next }))
    api.jobs.onChange((next) => {
      const before = new Map(get().jobs.map((j) => [j.id, j.stage]))
      set({ jobs: next })
      for (const j of next) {
        if (j.stage === 'done' && before.has(j.id) && before.get(j.id) !== 'done' && get().route.name !== 'studio') {
          const mediaId = j.mediaId
          get().toast(j.kind === 'transcribe' ? `Whisper is done with “${j.title}”` : `“${j.title}” is ready`, 'good', mediaId ? { label: 'Practise', run: () => get().go({ name: 'studio', mediaId }) } : undefined)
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

  toast(text, tone = 'info', action) {
    const id = ++toastId
    set({ toasts: [...get().toasts.filter((t) => t.text !== text).slice(-2), { id, text, tone, action }] })
    setTimeout(() => get().dismissToast(id), tone === 'error' || action ? 12000 : 6000)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  fail: (e) => get().toast(message(e), 'error'),
  putItem: (item) => set({ items: get().items.map((i) => (i.id === item.id ? item : i)) }),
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
