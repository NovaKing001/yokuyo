import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { KnownLevel, KnownStatus, KnownWords, LineText } from '@shared/types'
import { knownName } from '@shared/known'
import { usualParent } from '@shared/parents'
import { ownInUse } from '@/dictionary/own'
import { engine } from '@/lib/engine'
import { findLevel, lineLevels, markOf, type Found, type KnownMark } from '@/lib/known'
import { onThemeChange } from '@/lib/theme'
import { useApp } from '@/store/app'
import { useMissing } from './missing'
import { applyKnownColors, applySpokenColor } from './colors'

export const useKnownWords = create<{ words: KnownWords | null; status: KnownStatus | null }>(() => ({ words: null, status: null }))

const KANJI = /\p{Script=Han}/u, KANA = /[ぁ-んァ-ヶ]$/
const asked = new Set<string>()
let kana: Record<string, string[]> = {}
let real: ReadonlySet<string> = new Set()
const looked = new Set<string>()
let waiting: Promise<void> | null = null
/** What the main process doesn't know: whether words follow their parents and cries count, and which kana stand for them. */
const dressed = (words: KnownWords): KnownWords => ({ ...words, follow: useApp.getState().settings.knownParents, skipCries: useApp.getState().settings.knownSkipCries, kana, real })
/** Finds out which words with a level are surely meant when a text has them in kana. Each is only asked for once. */
async function learnKana(): Promise<void> {
  const { words } = useKnownWords.getState()
  if (!words) return
  const list: string[] = []
  for (const map of [words.own, words.asb, words.asbBase, words.anki]) for (const w in map) if (!asked.has(w)) { asked.add(w); if (KANJI.test(w)) list.push(w) }
  if (!list.length) return
  try {
    const found = await engine.kanaOf(list)
    if (!found.length) return
    kana = { ...kana }
    for (const [k, w] of found) kana[k] = [...new Set([...(Object.hasOwn(kana, k) ? kana[k] : []), w])]
    const now = useKnownWords.getState().words
    if (now) useKnownWords.setState({ words: dressed(now) })
  } catch { for (const w of list) asked.delete(w) } // Words in kana stay as they are until the next try.
}
/** Finds out which of the imported words are words: asbplayer also saves pieces such as されるの. */
async function learnReal(): Promise<void> {
  const { words } = useKnownWords.getState()
  if (!words) return
  const list = [...new Set([words.asb, words.asbBase, words.anki].flatMap((map) => Object.keys(map)))].filter((w) => !looked.has(w) && w.length > 1 && KANA.test(w))
  if (!list.length) return
  for (const w of list) looked.add(w)
  try {
    const found = await engine.haveEntry(list.map((surface) => ({ surface })))
    // As in the pop-up, an added dictionary is only asked about phrases with kanji: お疲れさまでした
    const rest = ownInUse(useApp.getState().dictionaries) ? list.filter((w, i) => !found[i] && KANJI.test(w)) : []
    const own: string[] = []
    for (let i = 0; i < rest.length; i += 40) own.push(...await window.yokuyo.dictionaries.known(rest.slice(i, i + 40)))
    real = new Set([...real, ...list.filter((_, i) => found[i]), ...own])
    const now = useKnownWords.getState().words
    if (now) useKnownWords.setState({ words: dressed(now) })
  } catch { for (const w of list) looked.delete(w) }
}
useApp.subscribe((s, before) => {
  if (s.dictionaries === before.dictionaries || !looked.size) return
  looked.clear()
  real = new Set()
  const { words } = useKnownWords.getState()
  if (words) useKnownWords.setState({ words: dressed(words) })
})
/** For whatever shows levels. The dictionary is only loaded once there is something to show them on. */
export function useKana(on: boolean): void {
  const words = useKnownWords((s) => s.words)
  useEffect(() => { if (on && words) waiting ??= moveMarks().then(learnReal).then(learnKana).finally(() => { waiting = null }) }, [on, words])
}

/** Keeps the levels up to date, for as long as the app is open. The words themselves are only here while they are shown. */
export function useKnownSync(): void {
  const on = useApp((s) => s.settings.knownWords)
  const look = useApp((s) => s.settings.knownLook)
  // For known.css
  useEffect(() => { document.documentElement.dataset.knownLook = look }, [look])
  const colors = useApp((s) => s.settings.knownColors)
  useEffect(() => { applyKnownColors(colors); return onThemeChange(() => applyKnownColors(colors)) }, [colors])
  const spoken = useApp((s) => s.settings.spokenColor)
  useEffect(() => { applySpokenColor(spoken); return onThemeChange(() => applySpokenColor(spoken)) }, [spoken])
  useEffect(() => window.yokuyo.known.onChange(({ status, words, mark, link }) => {
    const now = useKnownWords.getState().words
    const wanted = useApp.getState().settings.knownWords
    if (!now && !wanted) return useKnownWords.setState({ status })
    if (words) return useKnownWords.setState({ status, words: wanted ? dressed(words) : null })
    if (!now) return useKnownWords.setState({ status })
    if (link) {
      const parents = { ...now.parents }
      if (link.parent === null) delete parents[link.word]; else parents[link.word] = link.parent
      return useKnownWords.setState({ status, words: { ...now, parents } })
    }
    if (!mark) return useKnownWords.setState({ status })
    const own = { ...now.own }
    if (mark.level === null) delete own[mark.word]; else own[mark.word] = mark.level
    useKnownWords.setState({ status, words: { ...now, own } })
  }), [])
  useEffect(() => {
    if (!on) return useKnownWords.setState({ words: null })
    window.yokuyo.known.words().then((words) => useKnownWords.setState({ words: dressed(words) }), useApp.getState().fail)
  }, [on])
  const follow = useApp((s) => s.settings.knownParents)
  const cries = useApp((s) => s.settings.knownSkipCries)
  useEffect(() => { const { words } = useKnownWords.getState(); if (words) useKnownWords.setState({ words: dressed(words) }) }, [follow, cries])
}

const NONE: (KnownMark | undefined)[] = []
/** What to draw under each token of a line, for `data-known`. Empty while the setting is off. */
export function useKnown(text: LineText | null | undefined): (KnownMark | undefined)[] {
  const words = useKnownWords((s) => s.words)
  const all = useApp((s) => s.settings.knownAll)
  const on = useApp((s) => s.settings.knownWords)
  const missing = useMissing(text)
  useKana(on && !!text)
  // Until it is known whether a dictionary has it, a word has no mark that would only vanish again.
  return useMemo(() => (on && words && text ? lineLevels(text, words, undefined, missing && ((t) => missing(t) ?? true)).map((l) => markOf(l, all)) : NONE), [on, words, text, all, missing])
}
/** The level of one word, by any of its spellings. */
export function useLevel(forms: string[]): Found | null {
  const words = useKnownWords((s) => s.words)
  const key = forms.join('\t')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (words ? findLevel(words, forms) : null), [words, key])
}

/** Marks every spelling, so that the word is recognized however it is written. null takes the mark away.
 *  A form given along with its word, 駆け回れる with 駆け回る, keeps no status of its own: it shows the one of the word. */
export async function markWord(forms: string[], level: KnownLevel | null): Promise<void> {
  const { words } = useKnownWords.getState()
  const { known } = window.yokuyo
  const list = [...new Set(forms)]
  try {
    for (const f of list) {
      const base = useApp.getState().settings.knownParents ? usualParent(f) : undefined
      if (!base || !list.includes(base)) { await known.mark(f, level); continue }
      if (words && Object.hasOwn(words.own, f)) await known.mark(f, null)
      if (words?.parents && Object.hasOwn(words.parents, f)) await known.link(f, null)
    }
  } catch (e) { useApp.getState().fail(e) }
}
/** Marks that forms like 駆け回れる got while they opened as words of their own go to their word, if that has none. Else they stay until it is marked again. */
let moving = false
async function moveMarks(): Promise<void> {
  const { words } = useKnownWords.getState()
  const { settings, dictionaries, fail } = useApp.getState()
  if (moving || !words || !settings.knownParents) return
  const list = Object.keys(words.own).flatMap((w) => { const base = usualParent(w); return base && !Object.hasOwn(words.parents ?? {}, w) && !findLevel(words, [base]) ? [{ w, base }] : [] })
  if (!list.length) return
  moving = true
  try {
    const own = new Set<string>()
    if (ownInUse(dictionaries)) for (let i = 0; i < list.length; i += 20) for (const w of await window.yokuyo.dictionaries.known(list.slice(i, i + 20).flatMap((x) => [x.w, x.base]))) own.add(w)
    for (const { w, base } of list) {
      // A form that a dictionary explains by itself may well have its own.
      if (own.has(w) || (await engine.wordEntry({ surface: w }))?.word.meaning || !(own.has(base) || (await engine.wordEntry({ surface: base })))) continue
      const now = useKnownWords.getState().words
      if (!now || !Object.hasOwn(now.own, w) || findLevel(now, [base])) continue
      const level = now.own[w]
      await window.yokuyo.known.mark(base, level) // first, so that nothing is lost in between
      await window.yokuyo.known.mark(w, null)
    }
  } catch (e) { fail(e) } finally { moving = false }
}
const off = () => useApp.getState().toast('Turn on Known words in Settings to mark words.', 'info', { label: 'Settings', run: () => useApp.getState().go({ name: 'settings', section: 'known' }) })
let said: number | undefined
/** One message at a time: whoever marks word after word would cover the page with them. */
function say(name: string, level: KnownLevel): void {
  const app = useApp.getState()
  if (said !== undefined) app.dismissToast(said)
  app.toast(`${name} is now “${knownName(app.settings.knownNames, level)}”`)
  said = useApp.getState().toasts.at(-1)?.id
}
/** For the keys of the levels. `name`: says what was done, for when no picker is there to show it. */
export async function setLevel(forms: string[], level: KnownLevel, name?: string): Promise<void> {
  const { words } = useKnownWords.getState()
  if (!words) return off()
  await markWord(forms, level)
  if (name) say(name, level)
}
/** For one key: known, or not any more. */
export async function toggleKnown(name: string, forms: string[]): Promise<void> {
  const { words } = useKnownWords.getState()
  if (!words) return off()
  const now = findLevel(words, forms)
  const known = now?.level === 5
  if (known && now.source === 'own' && !now.via) await markWord(forms, null)
  else await markWord(forms, known ? 1 : 5)
  const after = findLevel(useKnownWords.getState().words ?? words, forms)
  say(name, after?.level ?? 0)
}
