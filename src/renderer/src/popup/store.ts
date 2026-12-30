import { create } from 'zustand'
import { shifted } from '@shared/readings'
import type { AnkiWord, DictWord, Reading, ScanWord, WordEntry, WordRange } from '@shared/types'
import { engine } from '@/lib/engine'
import { lineReadings } from '@/lib/readings'
import { ownInUse, ownWord } from '@/dictionary/own'
import type { Written } from '@/dictionary/Define'
import type { Picking } from '@/pictures/WebPicker'
import { isWord } from '@/lib/known'
import { useApp } from '@/store/app'
import type { Pointed } from './point'

/** What a word stands in: a subtitle, or a sentence of a book. */
export interface Line { id: string; text: string; /** where it begins in the text of its element, when that has more than this line */ from?: number; readings?: Reading[] }
/** The page whose lines are looked up, for what can be done with a word besides reading about it. */
export interface Host<L extends Line = Line> {
  /** the recording its lines are from; a book has none */
  mediaId?: string
  /** the line around a character of the element with this data-scan-cue */
  cue(id: string, at: number): L | undefined
  /** the video waits while a word is open */
  hold?(): void
  release?(): void
  card?(o: { word: AnkiWord; cue: L; /** look at it first */ check?: boolean }): Promise<void>
  /** Saves a word for the review, where there is no recording that could be used. `at`: where it stands in the line. False when nothing was saved */
  save?(o: { card: string; cue: L; at: WordRange }): Promise<boolean>
  /** says the line, or stops saying it */
  hear?(cue: L): Promise<void>
  practice?(cue: L): Promise<void>
}
let host: Host | null = null
export const getHost = () => host
/** Returns what takes it away again. */
export function setHost<L extends Line>(own: Host<L>): () => void {
  // It only ever gets back the lines that came from itself.
  const next = own as unknown as Host
  host = next
  return () => { if (host === next) { host = null; usePopup.getState().close() } }
}

export interface Found { scan: ScanWord; entry: WordEntry; /** no dictionary has it, so the entry is empty */ missing?: boolean; /** opened from the entry of the word in the text, so it doesn't stand there itself */ led?: boolean }
export interface Open {
  id: number
  found: Found[]
  /** which of them is shown */
  pick: number
  where: Pointed
  /** the line it stands in, when it is one of the host's */
  cue?: Line
}
/** A word that keys are for without being pointed at: the one Watch has stopped for. */
export interface Aim {
  word: Promise<Omit<Open, 'id'> | null>
  /** the same, once it is found */
  now: Omit<Open, 'id'> | null
  /** where the pointer was then. One that only rests somewhere takes no key away from the word */
  x: number
  y: number
}
interface PopupState {
  /** one for each word that was opened inside the one before */
  stack: Open[]
  /** stays until it is closed by hand */
  pinned: boolean
  aim: Aim | null
  /** a word with its whole entry */
  entry: WordEntry | null
  /** a word whose definition is being written */
  writing: Written | null
  /** a word whose picture is being looked for on a site */
  picking: Picking | null
  /** a picture is being added in the pop-up, which stays open meanwhile */
  adding: boolean
  show(depth: number, o: Omit<Open, 'id'>, pinned?: boolean): void
  choose(depth: number, pick: number): void
  /** leaves the first `keep` of them */
  close(keep?: number): void
}
let id = 0
export const usePopup = create<PopupState>((set, get) => ({
  stack: [],
  pinned: false,
  aim: null,
  entry: null,
  writing: null,
  picking: null,
  adding: false,
  show(depth, o, pinned) {
    if (!get().stack.length && useApp.getState().settings.popupPause) host?.hold?.()
    set({ stack: [...get().stack.slice(0, depth), { ...o, id: ++id }], pinned: pinned || (depth > 0 && get().pinned) })
  },
  choose: (depth, pick) => set({ stack: get().stack.slice(0, depth + 1).map((o, i) => (i === depth ? { ...o, pick } : o)) }),
  close(keep = 0) {
    const { stack } = get()
    if (stack.length <= keep) return
    set({ stack: stack.slice(0, keep), ...(keep ? {} : { pinned: false }) })
    if (!keep && !get().entry && !get().writing && !get().picking) host?.release?.()
  },
}))

const MOST = 6
/** Looks up what is under the pointer: phrases first, then the word, then smaller words in it. The word is there even when no dictionary has it, so that it can be given a level or a definition. */
export async function lookUpAt({ text, at, from, root, before = '', after = '' }: Pick<Pointed, 'text' | 'at'> & Partial<Pointed>): Promise<Found[]> {
  const id = root?.dataset.scanCue
  const line = id === undefined || from === undefined ? undefined : host?.cue(id, from + at)
  const whole = before + text + after
  const n = before.length
  const scans = (await engine.scanText(whole, at + n, line && shifted(lineReadings(line), (from ?? 0) - n - (line.from ?? 0), whole))).map((s) => (n ? { ...s, from: s.from - n, to: s.to - n } : s))
  // The word itself goes first: only so many can be asked for at once.
  const bare = (s: ScanWord): boolean => !s.entry?.word.meaning // the accent alone explains nothing
  const unknown = [...new Set(scans.filter((s) => !s.entry || (s.whole && bare(s))).sort((a, b) => +!!b.whole - +!!a.whole).map((s) => s.word))]
  const own = unknown.length && ownInUse(useApp.getState().dictionaries) ? new Set(await window.yokuyo.dictionaries.known(unknown)) : new Set<string>()
  // As in Yomitan, 駆け回れる opens 駆け回る. Only a form that a dictionary explains by itself, such as 書ける in some, comes first.
  const bases = new Set(scans.filter((s) => s.of && (s.entry || own.has(s.word))).map((s) => s.of))
  const forms = new Set(scans.filter((s) => s.whole && bases.has(s.word) && bare(s) && !own.has(s.word)).map((s) => s.word))
  const out: Found[] = []
  for (const found of scans) {
    if (out.length >= MOST) break
    if (forms.has(found.word) || (found.of && !bases.has(found.of))) continue
    const scan = found.of && !forms.has(found.of) ? { ...found, of: undefined } : found
    if (scan.entry) out.push({ scan, entry: scan.entry })
    else if (own.has(scan.word)) {
      const found = await window.yokuyo.dictionaries.lookup([scan.word], scan.reading)
      const kana = found.flatMap((f) => f.entries).find((e) => e.reading)?.reading ?? scan.reading
      const word: DictWord = ownWord({ word: scan.word, kana }, found)
      out.push({ scan, entry: { word, others: [], sure: true } })
    } else if (scan.whole && isWord(scan.word)) out.push({ scan, entry: { word: ownWord({ word: scan.word, kana: scan.reading }), others: [], sure: true }, missing: true })
  }
  return out
}
