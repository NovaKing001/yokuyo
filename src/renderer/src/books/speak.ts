import { create } from 'zustand'
import type { Book, BookSentence } from '@shared/books'
import { splitSentences } from '@shared/sentences'
import type { Cue, MediaItem, WordRange } from '@shared/types'
import { MAX_TEXT, voiceStyle } from '@shared/voices'
import { hush } from '@/lessons/sound'
import { engine } from '@/lib/engine'
import { reviewWord } from '@/popup/word'
import { saveWord } from '@/review/due'
import { useApp } from '@/store/app'
import { spokenText } from './spoken'

/** `kana`: the furigana that the book has in this sentence, by their place in the text of the block, as `from` and `to` are.
 *  Where the voice would read something else, it is given these */
export interface Said extends BookSentence { kana: { from: number; to: number; ruby: string }[] }

/** The same readings by their place in the sentence, or in the sentence without the space before it. */
export const kanaIn = (s: Said, from = s.from): Said['kana'] => s.kana.map((k) => ({ ...k, from: k.from - from, to: k.to - from }))
/** The sentence as it stands on a card: without the space that begins a paragraph. */
export const trimmed = (s: Said): { text: string; lead: number; kana: Said['kana'] } => {
  const lead = s.text.length - s.text.trimStart().length
  return { text: s.text.trim(), lead, kana: kanaIn(s, s.from + lead) }
}

const app = useApp.getState
const keyOf = (book: Pick<Book, 'id'>, s: BookSentence) => `${book.id}/${s.chapter}/${s.block}/${s.from}`

/** What the voice is busy with: getting a sentence ready, saying it, or making something to practice of it. */
export const useSpeaking = create<{ key: string | null; state: 'wait' | 'say' | 'practice' }>(() => ({ key: null, state: 'wait' }))
export const useSaying = (book: Pick<Book, 'id'>, s: BookSentence) => useSpeaking((x) => (x.key === keyOf(book, s) ? x.state : null))

/** Says what is missing, and how to get it. */
export async function voiceReady(why: string): Promise<boolean> {
  if (!app().voice?.installed) await app().refreshVoice()
  const { voice } = app()
  if (voice?.ok && voice.installed) return true
  if (voice && !voice.ok) app().toast('The program that runs the synthetic voice is missing from this build of Yokuyo.')
  else app().toast(`${why}, set up the synthetic voice once.`, 'info', { label: 'Set it up', run: () => app().go({ name: 'settings', section: 'voice' }) })
  return false
}

/** Pieces the voice can say at once. */
function parts(s: Said): Pick<Said, 'text' | 'kana'>[] {
  const kana = kanaIn(s)
  if (s.text.length <= MAX_TEXT) return [{ text: s.text, kana }]
  return splitSentences(s.text).map(({ from, to }) => ({ text: s.text.slice(from, to), kana: kana.filter((k) => k.from >= from && k.to <= to).map((k) => ({ ...k, from: k.from - from, to: k.to - from })) }))
}
const speakable = (text: string) => /[\p{L}\p{N}]/u.test(text)

let turn = 0
let player: HTMLAudioElement | undefined
let finish: (() => void) | undefined
/** the last sentence, because it is often wanted again */
let last: { key: string; sounds: Promise<ArrayBuffer>[] } | undefined

/** Says a sentence with the synthetic voice, or stops it when it is being said. Offers to set the voice up when it is missing. */
export async function hearSentence(book: Book, s: Said): Promise<void> {
  const place = keyOf(book, s)
  const again = useSpeaking.getState().key === place
  stopHearing()
  if (again) return
  const mine = ++turn
  useSpeaking.setState({ key: place, state: 'wait' })
  try {
    const list = parts(s).filter((p) => speakable(p.text))
    if (!list.length || !(await voiceReady('To hear a sentence'))) return
    hush() // a word that is being said
    const style = voiceStyle(app().settings.voiceStyle)
    const key = `${style} ${s.text} ${JSON.stringify(s.kana)}`
    const sounds = last?.key === key ? last.sounds : []
    last = { key, sounds }
    const get = (i: number) => {
      const p = (sounds[i] ??= spokenText(list[i]).then((text) => window.yokuyo.voice.sentence(text, style)).then((r) => r.wav))
      p.catch(() => { if (last?.sounds === sounds) last = undefined })
      return p
    }
    for (let i = 0; i < list.length; i++) {
      const wav = await get(i)
      if (mine !== turn) return
      if (i + 1 < list.length) void get(i + 1).catch(() => {}) // told when it is its turn
      useSpeaking.setState({ key: place, state: 'say' })
      await play(wav)
      if (mine !== turn) return
    }
  } catch (e) { if (mine === turn) app().fail(e) } finally { if (mine === turn) useSpeaking.setState({ key: null }) }
}
async function play(wav: ArrayBuffer): Promise<void> {
  const { volume, muted, playbackRate } = app().settings
  const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
  const el = (player = new Audio(url))
  el.volume = muted ? 0 : volume
  el.playbackRate = playbackRate // keeps the pitch
  try {
    await new Promise<void>((done, fail) => {
      finish = done
      el.onended = () => done()
      el.onerror = () => fail(new Error('The sentence can’t be played.'))
      el.play().catch((e: Error) => (e.name === 'AbortError' ? done() : fail(e)))
    })
  } finally {
    el.pause()
    URL.revokeObjectURL(url)
    if (player === el) player = finish = undefined
  }
}
export function stopHearing(): void {
  turn++
  finish?.()
  if (useSpeaking.getState().state !== 'practice') useSpeaking.setState({ key: null })
}

/** The sentence as a recording by the synthetic voice; the same one again when there is one. */
async function recordingOf(book: Book, s: Said): Promise<MediaItem> {
  const { text, kana } = trimmed(s)
  if (!speakable(text)) throw new Error('There is nothing to say in this sentence.')
  const spoken = await spokenText({ text, kana })
  const place = { chapter: s.chapter, block: s.block, at: s.from }
  const item = await window.yokuyo.voice.say(text, voiceStyle(app().settings.voiceStyle), undefined, { id: book.id, title: book.title, place, ...(spoken === text ? {} : { spoken }) })
  if (!app().items.some((i) => i.id === item.id)) useApp.setState((a) => ({ items: [item, ...a.items] }))
  return item
}
async function busy<T>(book: Book, s: Said, job: () => Promise<T>): Promise<T | undefined> {
  if (useSpeaking.getState().state === 'practice' && useSpeaking.getState().key) return undefined
  stopHearing()
  useSpeaking.setState({ key: keyOf(book, s), state: 'practice' })
  try { return await job() } catch (e) { app().fail(e); return undefined } finally { useSpeaking.setState({ key: null, state: 'wait' }) }
}

/** Opens the sentence in Practice. The way back from there leads to this place in the book. */
export async function practiceSentence(book: Book, s: Said): Promise<void> {
  const from = app().route
  await busy(book, s, async () => {
    if (!(await voiceReady('To practice a sentence'))) return
    const item = await recordingOf(book, s)
    // Whoever has gone somewhere else meanwhile stays there.
    if (app().route === from) app().go({ name: 'studio', mediaId: item.id, from: { name: 'read', id: book.id, place: { chapter: s.chapter, block: s.block, at: s.from } } })
  })
}

/** Which line of the recording a stretch of the sentence is in, and where in it. */
export function findInCues(text: string, cues: Cue[], at: WordRange): { cue: Cue; at: WordRange } | null {
  let from = 0
  for (const cue of cues) {
    const start = text.indexOf(cue.text, from)
    if (start < 0) continue
    from = start + cue.text.length
    if (at.from >= start && at.from < from) return { cue, at: { from: at.from - start, to: Math.min(at.to - start, cue.text.length) } }
  }
  return null
}
/** Puts a word of the sentence into the daily review, which needs its sound. `at`: in characters. */
export async function saveFromBook(book: Book, s: Said, card: string, at: WordRange): Promise<boolean> {
  return !!(await busy(book, s, async () => {
    if (!(await voiceReady('To practice words from books'))) return false
    const item = await recordingOf(book, s)
    const track = item.subtitles.find((t) => t.id === item.activeSubtitleId) ?? item.subtitles[0]
    const found = findInCues(s.text, track ? await window.yokuyo.subtitles.cues(item.id, track.id) : [], at)
    const word = found && reviewWord(await engine.analyzeText(found.cue.text), found.at)
    if (!word) throw new Error('This word could not be saved. Try another one.')
    const { cue } = found
    await saveWord(card, { mediaId: item.id, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, range: word.range })
    return true
  }))
}
