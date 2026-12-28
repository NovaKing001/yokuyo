import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { DictWord, LineText, WordRange, WordTry } from '@shared/types'
import { hasAccent } from '@/dictionary/own'
import { lookable, wordKey } from '@/dictionary/words'
import { engine } from '@/lib/engine'
import { usePopup } from '@/popup/store'
import { useApp, type Route } from '@/store/app'

const useTries = create<{ list: WordTry[] | null }>(() => ({ list: null }))
const load = () => window.yokuyo.wordTries.list().then((list) => useTries.setState({ list }))

/** How a word went the last time. */
export function useLastTry(w: DictWord): WordTry | undefined {
  const list = useTries((s) => s.list)
  const key = wordKey(w)
  useEffect(() => { if (!list) load().catch((e: unknown) => console.error('Earlier tries could not be read', e)) }, [list])
  return useMemo(() => list?.findLast((t) => `${t.word}|${t.kana}` === key), [list, key])
}
export async function saveTry(t: Omit<WordTry, 'at'>): Promise<void> {
  await window.yokuyo.wordTries.save(t)
  await load()
}

/** Opens the page for a word, and remembers where the learner came from. */
export function tryWord(word: DictWord): void {
  const { route, go } = useApp.getState()
  // The studio and the player find their place by themselves.
  const back: Route = route.name === 'studio' ? { name: 'studio', mediaId: route.mediaId, from: route.from } : route.name === 'watch' ? { name: 'watch', mediaId: route.mediaId }
    : route.name === 'dictionary' ? { name: 'dictionary', word } : route.name === 'sentences' ? route.back : route
  usePopup.getState().close()
  usePopup.setState({ entry: null })
  go({ name: 'sentences', word, back })
}
/** The same for a word picked in a line. */
export async function tryPicked(text: LineText, pick: WordRange): Promise<void> {
  const { fail, toast } = useApp.getState()
  const t = text.tokens[lookable(text, pick)[0]]
  try {
    const e = await engine.wordEntry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos })
    if (e && hasAccent(e.word)) tryWord(e.word)
    else toast(`The dictionary has no pitch accent for “${t.surface}”.`)
  } catch (e) { fail(e) }
}
