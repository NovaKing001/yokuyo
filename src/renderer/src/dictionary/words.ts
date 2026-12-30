import type { DictWord, LineText, VoiceWord, WordRange } from '@shared/types'
import { ipaOf } from '@engine/text/ipa'
import { voiceStyle } from '@shared/voices'
import { cardOf } from '@/lib/review'
import { patternOf, wordPatterns, type PatternId } from '@/lib/patterns'
import { isReal, type Clip, type LessonBook } from '@/lib/lessons'
import { hush, loadBook, play, playBytes } from '@/lessons/sound'
import { useApp } from '@/store/app'

export const wordPattern = (w: DictWord, accent = w.accents[0]): PatternId => patternOf(accent, w.morae.length)
export const wordKey = (w: DictWord) => `${w.word}|${w.kana}`
/** Nouns are said with が, because 橋 and 端 differ in nothing else. */
export const takesGa = (w: DictWord) => w.kind === 'n'
export const spoken = (w: DictWord, particle = takesGa(w)): VoiceWord => ({ word: w.word, kana: w.kana, accent: w.accents[0], particle })
/** The う that ends a verb is a sound of its own: 思う, but not 妹. */
export const wordIpa = (w: DictWord) => ipaOf(w.morae, w.kind === 'v' && /う$/.test(w.kana) ? [0, w.morae.length - 1] : undefined).join('')
/** Under which name a word from the dictionary goes into the daily review. */
export const cardOfWord = (w: DictWord) => { const ga = takesGa(w) ? 'が' : ''; return cardOf(w.word + ga, w.kana + ga) }

/** What the accent does, in words. */
export function describeAccent(w: DictWord, accent = w.accents[0]): string {
  const n = w.morae.length
  if (!accent) return n === 1 ? 'Low, and a particle after it is high.' : 'Rises after the first kana and never falls.'
  if (accent === n) return n === 1 ? 'High, and a particle after it is low.' : 'Rises, and falls only on what follows, such as が.'
  return `Falls after ${w.morae[accent - 1]}.`
}

/** A real recording of exactly this word with this accent, if the lessons have one. */
export async function recordingOf(w: DictWord): Promise<Clip | null> {
  const book: LessonBook = await loadBook()
  const same = [...book.clips.values()].filter((c) => isReal(c) && !c.particle && c.word === w.word && c.kana.join('') === w.kana && c.accent === w.accents[0])
  return same[0] ?? null
}

const said = new Map<string, Promise<ArrayBuffer>>()
/** The synthetic voice, which keeps to the accent of the dictionary. */
export async function hearSynthetic(w: DictWord, particle = takesGa(w)): Promise<void> {
  hush()
  const style = voiceStyle(useApp.getState().settings.voiceStyle)
  const key = `${wordKey(w)}/${w.accents[0]}/${particle}/${style}`
  let sound = said.get(key)
  if (!sound) {
    sound = window.yokuyo.voice.word(spoken(w, particle), style)
    sound.catch(() => said.delete(key))
    said.set(key, sound)
    if (said.size > 200) said.delete(said.keys().next().value!)
  }
  await playBytes(await sound)
}

/** Someone on JapanesePod101 or Wiktionary; false when nobody there has said the word, or that is switched off. */
export async function hearOnline(w: DictWord): Promise<boolean> {
  if (!useApp.getState().settings.wordRecordings || !w.kana) return false
  const found = await window.yokuyo.recordings.find(w.word, w.kana, w.also)
  if (found) await playBytes(found.bytes)
  return !!found
}
/** The best that there is: a recording of exactly this accent, any other person, the synthetic voice. False when there is nothing. */
export async function hearWord(w: DictWord): Promise<boolean> {
  const known = w.accents.length > 0
  const real = known ? await recordingOf(w) : null
  if (real) { await play(real); return true }
  if (await hearOnline(w)) return true
  if (!known || !useApp.getState().voice?.installed) return false
  await hearSynthetic(w)
  return true
}

/** The word around a token as the daily review counts it: 食べています is one. */
export function wholeWord(text: LineText, pick: WordRange): WordRange {
  return wordPatterns(text).find((w) => w.from <= pick.from && w.to >= pick.to) ?? pick
}
/** The words of a pick that a dictionary can have. A particle or an ending alone leads to the word it belongs to. */
export function lookable(text: LineText, pick: WordRange): number[] {
  const said = (i: number) => !!text.tokens[i]?.moraCount
  const word = (i: number) => !/^(助詞|助動詞|記号|フィラー)$/.test(text.tokens[i].pos)
  const inside = Array.from({ length: pick.to - pick.from + 1 }, (_, i) => pick.from + i).filter(said)
  const own = inside.filter(word)
  if (own.length) return own
  let i = pick.from - 1
  while (said(i) && !word(i)) i--
  return said(i) ? [i] : inside
}
