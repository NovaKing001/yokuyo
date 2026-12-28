import { create } from 'zustand'
import type { Cue, DictWord, ScanWord, WordEntry } from '@shared/types'
import { engine } from '@/lib/engine'
import { ownInUse, ownWord } from '@/dictionary/own'
import { useApp } from '@/store/app'
import type { Pointed } from './point'

/** The page whose lines are looked up, for what can be done with a word besides reading about it. */
export interface Host {
  mediaId: string
  cue(id: string): Cue | undefined
  /** the video waits while a word is open */
  hold?(): void
  release?(): void
  card?(o: { word: import('@shared/types').AnkiWord; cue: Cue; /** look at it first */ check?: boolean }): Promise<void>
}
let host: Host | null = null
export const getHost = () => host
/** Returns what takes it away again. */
export function setHost(next: Host): () => void {
  host = next
  return () => { if (host === next) { host = null; usePopup.getState().close() } }
}

export interface Found { scan: ScanWord; entry: WordEntry }
export interface Open {
  id: number
  found: Found[]
  /** which of them is shown */
  pick: number
  where: Pointed
  /** the line it stands in, when it is one of the host's */
  cue?: Cue
}
interface PopupState {
  /** one for each word that was opened inside the one before */
  stack: Open[]
  /** stays until it is closed by hand */
  pinned: boolean
  /** a word with its whole entry */
  entry: WordEntry | null
  show(depth: number, o: Omit<Open, 'id'>, pinned?: boolean): void
  choose(depth: number, pick: number): void
  /** leaves the first `keep` of them */
  close(keep?: number): void
}
let id = 0
export const usePopup = create<PopupState>((set, get) => ({
  stack: [],
  pinned: false,
  entry: null,
  show(depth, o, pinned) {
    if (!get().stack.length && useApp.getState().settings.popupPause) host?.hold?.()
    set({ stack: [...get().stack.slice(0, depth), { ...o, id: ++id }], pinned: pinned || (depth > 0 && get().pinned) })
  },
  choose: (depth, pick) => set({ stack: get().stack.slice(0, depth + 1).map((o, i) => (i === depth ? { ...o, pick } : o)) }),
  close(keep = 0) {
    const { stack } = get()
    if (stack.length <= keep) return
    set({ stack: stack.slice(0, keep), ...(keep ? {} : { pinned: false }) })
    if (!keep && !get().entry) host?.release?.()
  },
}))

const MOST = 6
/** Looks up what is under the pointer: phrases first, then the word, then smaller words in it. */
export async function lookUpAt({ text, at }: Pick<Pointed, 'text' | 'at'>): Promise<Found[]> {
  const scans = await engine.scanText(text, at)
  const unknown = [...new Set(scans.filter((s) => !s.entry).map((s) => s.word))]
  const own = unknown.length && ownInUse(useApp.getState().dictionaries) ? new Set(await window.yokuyo.dictionaries.known(unknown)) : new Set<string>()
  const out: Found[] = []
  for (const scan of scans) {
    if (out.length >= MOST) break
    if (scan.entry) out.push({ scan, entry: scan.entry })
    else if (own.has(scan.word)) {
      const found = await window.yokuyo.dictionaries.lookup([scan.word], scan.reading)
      const kana = found.flatMap((f) => f.entries).find((e) => e.reading)?.reading ?? scan.reading
      const word: DictWord = ownWord({ word: scan.word, kana }, found)
      out.push({ scan, entry: { word, others: [], sure: true } })
    }
  }
  return out
}
