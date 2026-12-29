import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { LineText, TextToken } from '@shared/types'
import { ownInUse } from '@/dictionary/own'
import { engine } from '@/lib/engine'
import { wordHeads } from '@/lib/known'
import { useApp } from '@/store/app'

/** A word as the dictionary is asked for it. A count of a book knows neither reading nor kind. */
type Ask = { surface: string; lemma?: string; reading?: string; pos?: string }
/** How many are asked for at once, by the engine and by the added dictionaries. */
const MANY = 500
const SOME = 40

const keyOf = (w: Ask) => [w.surface, w.lemma, w.reading, w.pos].join('\t')
const askOf = (t: TextToken): Ask => ({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos || undefined })

/** Whether a dictionary in use has the word, for each that was asked for. */
const has = new Map<string, boolean>()
/** `answers` goes up with every answer, `round` when the dictionaries have changed and everything has to be asked again. */
const useAnswers = create<{ answers: number; round: number }>(() => ({ answers: 0, round: 0 }))
const waiting = new Map<string, Ask>()
let running: Promise<void> | null = null

async function answer(list: [string, Ask][]): Promise<void> {
  const { round } = useAnswers.getState()
  let found: boolean[]
  try {
    found = await engine.haveEntry(list.map(([, w]) => w))
    const names = ownInUse(useApp.getState().dictionaries) ? [...new Set(list.flatMap(([, w], i) => (found[i] ? [] : [w.lemma ?? w.surface])))] : []
    const own = new Set<string>()
    for (let i = 0; i < names.length; i += SOME) for (const w of await window.yokuyo.dictionaries.known(names.slice(i, i + SOME))) own.add(w)
    found = list.map(([, w], i) => found[i] || own.has(w.lemma ?? w.surface))
  } catch (e) {
    // Better a word too many with a status than one that is gone for no reason.
    useApp.getState().fail(e)
    found = list.map(() => true)
  }
  if (round !== useAnswers.getState().round) return
  list.forEach(([key], i) => has.set(key, found[i]))
}
async function run(): Promise<void> {
  await Promise.resolve() // so that all lines of a page are here
  while (waiting.size) {
    const list = [...waiting].slice(0, MANY)
    for (const [key] of list) waiting.delete(key)
    await answer(list)
    useAnswers.setState((s) => ({ answers: s.answers + 1 }))
  }
  running = null
}
async function ask(words: Ask[]): Promise<void> {
  for (const w of words) { const key = keyOf(w); if (!has.has(key)) waiting.set(key, w) }
  if (waiting.size) running ??= run()
  await running
}
useApp.subscribe((s, before) => {
  if (s.dictionaries === before.dictionaries) return
  has.clear()
  useAnswers.setState((a) => ({ answers: a.answers + 1, round: a.round + 1 }))
})
export const skipsMissing = (): boolean => { const { knownWords, knownSkipMissing } = useApp.getState().settings; return knownWords && knownSkipMissing }
const headsOf = (line: LineText, heads = wordHeads(line)): Ask[] => line.tokens.filter((_, i) => heads[i] === i).map(askOf)

/** While the setting is on: whether a word of this line is in no dictionary, undefined as long as that isn't known. */
export function useMissing(line: LineText | null | undefined, heads?: number[]): ((t: TextToken) => boolean | undefined) | undefined {
  const on = useApp((s) => s.settings.knownWords && s.settings.knownSkipMissing)
  const { answers, round } = useAnswers()
  useEffect(() => { if (on && line) void ask(headsOf(line, heads)) }, [on, line, heads, round])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (on ? (t) => { const h = has.get(keyOf(askOf(t))); return h === undefined ? undefined : !h } : undefined), [on, answers])
}
/** The same for whole lines at once. Undefined while the setting is off. */
export async function missingIn(lines: LineText[]): Promise<((t: TextToken) => boolean) | undefined> {
  if (!skipsMissing()) return undefined
  await ask(lines.flatMap((l) => headsOf(l)))
  return (t) => has.get(keyOf(askOf(t))) === false
}
/** The same with what is known by now, for when there is no time to ask. */
export const missingNow = (): ((t: TextToken) => boolean) | undefined => (skipsMissing() ? (t) => has.get(keyOf(askOf(t))) === false : undefined)
/** The same for the counted words of a book. */
export async function missingOf(words: { surface: string; form: string }[]): Promise<((surface: string, form: string) => boolean) | undefined> {
  if (!skipsMissing()) return undefined
  const askFor = (surface: string, form: string): Ask => ({ surface, lemma: form || undefined })
  await ask(words.map((w) => askFor(w.surface, w.form)))
  return (surface, form) => has.get(keyOf(askFor(surface, form))) === false
}
