import { useMemo, useSyncExternalStore } from 'react'
import type { FuriganaRule } from '@shared/furigana'
import type { KnownLevel, KnownWords, LineText } from '@shared/types'
import { useKana, useKnownWords } from '@/known/marks'
import { useMissing, useOpened } from '@/known/missing'
import { furiganaRules, statusWants } from '@/lib/furigana'
import { lineLevels, markOf, openedIn, wordHeads, type KnownMark } from '@/lib/known'
import { useApp } from '@/store/app'
import { analyzeBlock, BATCH } from './analyze'

export interface ReadText {
  /** null until it has been analyzed */
  line: LineText | null
  /** for data-known, by token; follows the settings and changes as soon as a word is marked. Empty when statuses are off */
  marks: (KnownMark | undefined)[]
  /** whether furigana `unknown` shows the readings of this token */
  hard: boolean[]
  /** what was chosen for the furigana of single words, by token; empty when nothing was */
  rules: (FuriganaRule | undefined)[]
}
interface Entry { line: LineText; heads: number[] }

/** Characters whose words are kept, several pages in both directions. The ones on screen always stay. */
const KEEP = 24_000
/** Once no page has shown a text for this long, in ms, all are let go. */
const LINGER = 60_000

const done = new Map<string, Entry>()
const watchers = new Map<string, Set<() => void>>()
let size = 0
let watched = 0
let leaving: ReturnType<typeof setTimeout> | undefined

function touch(text: string): void {
  const e = done.get(text)
  if (e) { done.delete(text); done.set(text, e) }
}
function keep(text: string, line: LineText): void {
  if (!done.has(text)) size += text.length
  done.set(text, { line, heads: wordHeads(line) })
  for (const old of done.keys()) {
    if (size <= KEEP) break
    if (old === text || watchers.has(old)) continue
    done.delete(old)
    size -= old.length
  }
  watchers.get(text)?.forEach((f) => f())
}

/** What is on screen goes first. */
const wanted = new Set<string>()
const ahead = new Set<string>()
let running = false
function next(): string[] {
  const out: string[] = []
  let n = 0
  for (const from of [wanted, ahead]) {
    for (const t of from) {
      if (out.length && (n + t.length > BATCH || from === ahead && wanted.size)) return out
      from.delete(t)
      if (done.has(t)) continue
      out.push(t)
      n += t.length
    }
    if (out.length) return out
  }
  return out
}
async function run(): Promise<void> {
  if (running) return
  running = true
  try {
    await Promise.resolve() // so that everything that appears together is here
    for (let list = next(); list.length; list = next()) {
      await Promise.all(list.map(async (t) => keep(t, await analyzeBlock(t))))
    }
  } catch (e) {
    wanted.clear()
    ahead.clear()
    useApp.getState().fail(e)
  } finally { running = false }
}

function watch(text: string, changed: () => void): () => void {
  clearTimeout(leaving)
  const own = watchers.get(text) ?? new Set()
  watchers.set(text, own.add(changed))
  watched++
  touch(text)
  if (text && !done.has(text)) { ahead.delete(text); wanted.add(text); void run() }
  return () => {
    own.delete(changed)
    if (!own.size) { watchers.delete(text); wanted.delete(text) }
    if (--watched) return
    clearTimeout(leaving)
    leaving = setTimeout(() => { done.clear(); ahead.clear(); size = 0 }, LINGER)
  }
}

/** Words such as こと and さん are nothing to learn, so they are only marked once somebody has given them a level. */
export const readMarks = (line: LineText, heads: number[], levels: (KnownLevel | null)[], all: boolean): (KnownMark | undefined)[] =>
  levels.map((l, i) => (l === 0 && line.tokens[heads[i]]?.kind === 'grammar' && !openedIn(line)?.[i]?.phrase ? undefined : markOf(l, all)))

const NONE: ReadText = { line: null, marks: [], hard: [], rules: [] }
/** The words of one block. Blocks that appear together are analyzed together, and answers are kept while the book is open. */
export function useReadText(text: string): ReadText {
  const words: KnownWords | null = useKnownWords((s) => s.words)
  const on = useApp((s) => s.settings.knownWords)
  const shown = useApp((s) => s.settings.bookStatuses)
  const all = useApp((s) => s.settings.bookKnownAll)
  const by = useApp((s) => s.settings.furiganaLevels)
  const plain = useApp((s) => s.settings.furiganaPlain)
  const chosen = useApp((s) => s.settings.furiganaWords)
  const entry = useSyncExternalStore(useMemo(() => (f: () => void) => watch(text, f), [text]), () => done.get(text))
  const missing = useMissing(entry?.line, entry?.heads)
  const opened = useOpened(entry?.line)
  useKana(on && !!entry)
  return useMemo(() => {
    if (!entry) return NONE
    const { line, heads } = entry
    const levels = on && words ? lineLevels(line, words, heads, missing && ((t) => !!missing(t))) : null
    // Until it is known whether a dictionary has it, a word has no mark that would only vanish again.
    const drawn = levels && words && missing ? lineLevels(line, words, heads, (t) => missing(t) ?? true) : levels
    return { line, marks: drawn && shown && opened ? readMarks(line, heads, drawn, all) : NONE.marks, hard: statusWants(line, heads, levels, { levels: by, plain }), rules: furiganaRules(line, chosen, heads) }
  }, [entry, words, on, shown, all, missing, opened, by, plain, chosen])
}
/** Analyzes texts ahead, for the page that comes next. */
export function prepareTexts(texts: string[]): void {
  for (const t of texts) if (done.has(t)) touch(t); else if (t && !wanted.has(t)) ahead.add(t)
  if (ahead.size) void run()
}
/** The words of some texts, which are often there already because the page shows them. */
export const readTexts = (texts: string[]): Promise<LineText[]> => Promise.all(texts.map((t) => done.get(t)?.line ?? analyzeBlock(t)))
/** For the tests. */
export const cached = () => ({ texts: [...done.keys()], size })
