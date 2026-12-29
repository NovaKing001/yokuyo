import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { LineText, ReviewEntry, SavedPlace, TakeMeta } from '@shared/types'
import { flat } from '@shared/readings'
import { engine } from '@/lib/engine'
import { allWords, savedPlaces, textKey, today, withSaved, type Due, type Word } from '@/lib/review'
import { partOn } from '@shared/parts'
import { useApp } from '@/store/app'

interface ReviewState {
  ready: boolean
  words: Map<string, Word>
  log: ReviewEntry[]
  takes: TakeMeta[]
  list: Due[]
}
export const useReview = create<ReviewState>(() => ({ ready: false, words: new Map(), log: [], takes: [], list: [] }))

/** Older practice says little about today. */
const REACH = 60 * 86_400_000
/** by the line's text and how its words were read */
const texts = new Map<string, LineText | null>()
let running: Promise<void> | null = null
let again = false

/** Works out today's words anew. Only words whose video is still in the library can be practised. */
export function refreshReview(): Promise<void> {
  if (!partOn(useApp.getState().settings, 'review')) return Promise.resolve()
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      const [takes, log] = await Promise.all([window.yokuyo.takes.list({ since: Date.now() - REACH }), window.yokuyo.review.log()])
      const here = new Set(useApp.getState().items.filter((i) => !i.watchOnly).map((i) => i.id))
      const usable = takes.filter((t) => here.has(t.mediaId) && t.cueText)
      for (const t of usable) {
        if (!texts.has(textKey(t))) texts.set(textKey(t), await engine.analyzeText(flat(t.cueText), true, t.readings).catch(() => null))
      }
      const words = withSaved(allWords(usable, texts), log, (id) => here.has(id))
      if (partOn(useApp.getState().settings, 'review')) useReview.setState({ ready: true, words, log: [...log], takes, list: today(words, log) })
    } while (again)
  })().finally(() => { running = null })
  return running
}

/** Puts a word into the review, to be practised where it was found. */
export async function saveWord(card: string, add: SavedPlace): Promise<void> {
  const e = await window.yokuyo.review.save({ card, add })
  useReview.setState((s) => ({ log: [...s.log, e] }))
  await refreshReview()
}
export async function unsaveWord(card: string): Promise<void> {
  const e = await window.yokuyo.review.save({ card, drop: true })
  useReview.setState((s) => ({ log: [...s.log, e] }))
  await refreshReview()
}
export function useSaved(card: string | null): boolean {
  const log = useReview((s) => s.log)
  return useMemo(() => !!card && savedPlaces(log).has(card), [log, card])
}

/** Keeps the count in the navigation right. */
export function useReviewCount(on: boolean): number {
  const items = useApp((s) => s.items)
  useEffect(() => {
    if (!on) return useReview.setState({ ready: false, words: new Map(), log: [], takes: [], list: [] })
    // The first pictures of the app come first.
    const t = setTimeout(() => void refreshReview().catch((e: unknown) => console.error('Could not work out the review', e)), useReview.getState().ready ? 0 : 1500)
    return () => clearTimeout(t)
  }, [items, on])
  useEffect(() => (on ? window.yokuyo.takes.onChange(() => void refreshReview().catch(() => {})) : undefined), [on])
  return useReview((s) => s.list.length)
}
