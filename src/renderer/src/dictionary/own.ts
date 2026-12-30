import { useEffect, useState } from 'react'
import type { Dictionary, DictWord, OwnFound, OwnWord } from '@shared/types'
import { splitMorae } from '@/lib/kana'
import { useApp } from '@/store/app'
import { wordKey } from './words'

export const spellingsOf = (w: DictWord): string[] => [w.word, ...(w.also ?? [])]
export const ownInUse = (all: Dictionary[]): boolean => all.some((d) => !d.builtIn && d.enabled)

/** Where the English meaning belongs: right under the word, among the added dictionaries, or nowhere. */
export function englishPlace(all: Dictionary[]): 'head' | 'list' | 'off' {
  // Neither does a dictionary that only holds frequencies.
  // Definitions the learner wrote don't move the English one: they are only there for some words.
  const used = all.filter((d) => d.enabled && !d.mine && (d.builtIn || d.entries || d.pitches))
  if (!used.some((d) => d.builtIn)) return 'off'
  return used[0].builtIn ? 'head' : 'list'
}

/** A word that only an added dictionary has, or whose accent only an added dictionary knows. */
export function ownWord({ word, kana }: OwnWord, found: OwnFound[] = []): DictWord {
  const morae = splitMorae(kana)
  const accents = [...new Set(found.flatMap((f) => f.accents))].filter((a) => a <= morae.length)
  return { word, kana, morae, accents: morae.length ? accents : [] }
}
/** Without an accent there is no melody to show, say or practise. */
export const hasAccent = (w: DictWord): boolean => w.accents.length > 0

/** Always the same one, so that nothing is drawn again for it. */
const NONE: OwnFound[] = []
/** The definition the learner wrote, as they typed it. */
export function writtenOf(found: OwnFound[] | undefined, word: string): { kana: string; text: string } | undefined {
  const e = found?.find((f) => f.id === 'mine')?.entries.find((x) => x.term === word)
  return e && { kana: e.reading, text: e.defs.flat().filter((n) => typeof n === 'string').join('') }
}

/** What the added dictionaries say about a word; undefined while they are asked. */
export function useOwn(word: DictWord): OwnFound[] | undefined {
  const dictionaries = useApp((s) => s.dictionaries)
  const [found, setFound] = useState<{ key: string; list: OwnFound[] }>()
  const key = wordKey(word)
  const used = ownInUse(dictionaries)
  useEffect(() => {
    if (!used) return setFound(undefined)
    let live = true
    window.yokuyo.dictionaries.lookup(spellingsOf(word), word.kana).then((list) => { if (live) setFound({ key, list }) }, (e: unknown) => { useApp.getState().fail(e); if (live) setFound({ key, list: [] }) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, used, dictionaries])
  return !used ? NONE : found?.key === key ? found.list : undefined
}

/** The short meaning of each word in a list, from the first dictionary that has it. */
export function useGlosses(words: DictWord[]): (w: DictWord) => string {
  const dictionaries = useApp((s) => s.dictionaries)
  const [known, setKnown] = useState<{ of: Dictionary[]; text: Map<string, string> }>()
  const plain = !ownInUse(dictionaries) && englishPlace(dictionaries) === 'head'
  useEffect(() => {
    if (plain || !words.length) return
    let live = true
    window.yokuyo.dictionaries.glosses(words.map((w) => ({ words: spellingsOf(w), kana: w.kana, meaning: w.meaning }))).then((list) => {
      if (live) setKnown({ of: dictionaries, text: new Map(words.map((w, i) => [wordKey(w), list[i] ?? ''])) })
    }, () => {})
    return () => { live = false }
  }, [words, plain, dictionaries])
  return (w) => (plain ? w.meaning ?? '' : (known?.of === dictionaries ? known.text.get(wordKey(w)) : undefined) ?? '')
}

/** A word as an added dictionary has it, with an accent if one of them gives it. */
export async function openOwn(w: OwnWord): Promise<DictWord> {
  return ownWord(w, w.kana ? await window.yokuyo.dictionaries.lookup([w.word], w.kana) : [])
}
