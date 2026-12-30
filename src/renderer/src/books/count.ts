import { useEffect } from 'react'
import { create } from 'zustand'
import { blockText, type BookWordKind, type BookWords } from '@shared/books'
import type { KnownWords, LineText } from '@shared/types'
import { useKana, useKnownWords } from '@/known/marks'
import { missingOf } from '@/known/missing'
import { useApp } from '@/store/app'
import { findLevel, parentOf, rootOf, wordHeads } from '@/lib/known'
import { engine } from '@/lib/engine'
import { message } from '@/lib/format'
import { BATCH, pieces } from './analyze'

/** Goes up when words are cut or sorted in another way, so that every book is counted again. */
export const VERSION = 4
/** Between two batches, in ms, so that the computer stays free for whatever else is going on. */
const PAUSE = 30
/** After a mark, in ms, so that several in a row are one change. */
const SETTLE = 300

/** Shares by how often the words come up, 0..1; `words`: how many of them there are. */
export interface Coverage { words: number; known: number; learning: number; different: number; differentKnown: number }
type Counts = Map<string, number>
const KINDS: Record<string, BookWordKind> = { grammar: 1, name: 2, number: 3, cry: 1 }

/** Adds the words of a text, each once with all its endings. */
export function countWords(line: LineText, into: Counts): void {
  wordHeads(line).forEach((h, i) => {
    if (h !== i) return
    const { surface, dictionaryForm, kind } = line.tokens[i]
    const key = `${surface}\t${dictionaryForm ?? ''}\t${kind ? KINDS[kind] : 0}`
    into.set(key, (into.get(key) ?? 0) + 1)
  })
}
export const wordList = (c: Counts): BookWords['words'] =>
  [...c].sort((a, b) => b[1] - a[1]).map(([key, n]) => { const [surface, form, kind] = key.split('\t'); return [surface, form, n, +kind as BookWordKind] })
const forms = (surface: string, form: string) => (form ? [surface, form] : [surface])

/** Whether no dictionary has a word, so that it counts as ignored. */
type Missing = (surface: string, form: string) => boolean
/** Undefined while words without an entry count like all others. */
export const missingFrom = ({ words }: BookWords): Promise<Missing | undefined> => missingOf(words.flatMap(([surface, form, , kind]) => (kind ? [] : [{ surface, form }])))

export function coverageOf({ words }: BookWords, levels: KnownWords, missing?: Missing): Coverage {
  let [all, known, learning] = [0, 0, 0]
  const different = new Map<string, boolean>()
  for (const [surface, form, n, kind] of words) {
    if (kind) continue
    const level = findLevel(levels, forms(surface, form))?.level ?? (missing?.(surface, form) && !parentOf(levels, forms(surface, form)) ? -1 : 0)
    if (level === -1) continue
    all += n
    if (level === 5) known += n
    else if (level) learning += n
    different.set(form || surface, level === 5 || !!different.get(form || surface))
  }
  return { words: all, known: all && known / all, learning: all && learning / all, different: different.size, differentKnown: [...different.values()].filter(Boolean).length }
}
export interface NewWord { form: string; /** the way it stands in the text most often */ surface: string; count: number }
/** The words nobody has marked, the most frequent first. */
export function unmarked({ words }: BookWords, levels: KnownWords, missing?: Missing): NewWord[] {
  const out = new Map<string, NewWord>()
  for (const [surface, form, count, kind] of words) {
    // 書ける is as new as 書く, which it follows.
    const root = rootOf(levels, forms(surface, form))
    const name = root ?? (form || surface)
    if (kind || /^[ぁ-ゖァ-ヺー]$/.test(name) || findLevel(levels, forms(surface, form)) || (!root && missing?.(surface, form))) continue
    const had = out.get(name)
    if (had) had.count += count; else out.set(name, { form: name, surface, count })
  }
  return [...out.values()].sort((a, b) => b.count - a.count)
}

// ───────── counting in the background ─────────
interface State {
  of: Record<string, Coverage>
  /** the book that is being counted, and how far that is */
  busy: { id: string; done: number } | null
  failed: Record<string, string>
}
export const useCounts = create<State>(() => ({ of: {}, busy: null, failed: {} }))
const set = useCounts.setState
/** Books that a page shows now, and how many times. */
const shown = new Map<string, number>()
/** Books whose coverage has to be worked out: not counted yet, or something was marked. */
const stale = new Set<string>()
/** One that was left in the middle, to go on with. */
let partial: { id: string; chapter: number; counts: Counts } | null = null
let running = false

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** null when the page was left before it was done. */
async function count(id: string, chapters: number): Promise<BookWords | null> {
  const own = (partial = partial?.id === id ? partial : { id, chapter: 0, counts: new Map() })
  for (; own.chapter < chapters; own.chapter++) {
    set({ busy: { id, done: own.chapter / chapters } })
    if (!shown.has(id)) return null
    const { blocks } = await window.yokuyo.books.chapter(id, own.chapter)
    // Only a whole chapter is added, so that going on later counts nothing twice.
    const counts: Counts = new Map()
    let batch: string[] = []
    let n = 0
    const flush = async () => {
      const lines = await Promise.all(batch.map((t) => engine.analyzeText(t, true)))
      for (const l of lines) countWords(l, counts)
      batch = []
      n = 0
      await sleep(PAUSE)
    }
    for (const p of blocks.flatMap((b) => pieces(blockText(b)))) {
      if (!p) continue
      if (n && n + p.length > BATCH) await flush()
      if (!shown.has(id)) return null
      batch.push(p)
      n += p.length
      if (n >= BATCH) set({ busy: { id, done: Math.min(1, (own.chapter + 0.5) / chapters) } })
    }
    if (batch.length) await flush()
    for (const [k, v] of counts) own.counts.set(k, (own.counts.get(k) ?? 0) + v)
  }
  const words: BookWords = { version: VERSION, words: wordList(own.counts) }
  partial = null
  await window.yokuyo.books.saveWords(id, words)
  return words
}
/** The words of a book that was counted before. */
export async function savedWords(id: string): Promise<BookWords | null> {
  const w = await window.yokuyo.books.words(id)
  return w?.version === VERSION ? w : null
}
async function run(): Promise<void> {
  if (running) return
  running = true
  await Promise.resolve() // so that a whole shelf is here
  const later = new Set<string>()
  while (stale.size) {
    // Books that were counted before are only read, so they come first.
    const [id] = stale
    stale.delete(id)
    const levels = useKnownWords.getState().words
    if (!shown.has(id) || !levels) continue
    try {
      let words = await savedWords(id)
      if (!words) {
        if (!later.has(id) && [...stale].some((x) => !later.has(x))) { later.add(id); stale.add(id); continue }
        const book = (await window.yokuyo.books.list()).find((b) => b.id === id)
        if (!book?.chars.length) continue
        words = await count(id, book.chars.length)
      }
      const missing = words && (await missingFrom(words))
      const now = useKnownWords.getState().words
      if (words && now) set((s) => ({ of: { ...s.of, [id]: coverageOf(words, now, missing ?? undefined) } }))
    } catch (e) { set((s) => ({ failed: { ...s.failed, [id]: message(e) } })) } finally { set({ busy: null }) }
  }
  running = false
}
export function countAgain(id: string): void {
  set((s) => { const { [id]: _, ...failed } = s.failed; return { failed } })
  stale.add(id)
  void run()
}
let settle: ReturnType<typeof setTimeout> | undefined
const again = (after: number) => {
  clearTimeout(settle)
  settle = setTimeout(() => { for (const id of shown.keys()) stale.add(id); if (shown.size) void run() }, after)
}
useKnownWords.subscribe((s, before) => { if (s.words !== before.words) again(before.words ? SETTLE : 0) })
useApp.subscribe((s, before) => { if (s.settings.knownSkipMissing !== before.settings.knownSkipMissing || (s.settings.knownSkipMissing && s.dictionaries !== before.dictionaries)) again(SETTLE) })
/** Counts the words of a book if nobody has yet, for as long as the page shows it. null: not known yet. */
export function useCoverage(id: string, on: boolean): Coverage | null {
  useKana(on)
  useEffect(() => {
    if (!on) return
    shown.set(id, (shown.get(id) ?? 0) + 1)
    stale.add(id)
    void run()
    return () => {
      const n = shown.get(id)! - 1
      if (n) shown.set(id, n); else shown.delete(id)
    }
  }, [id, on])
  return useCounts((s) => s.of[id] ?? null)
}
