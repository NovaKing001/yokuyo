import type { Cue, DictWord, LineText, MediaItem, PitchTrack, Recording } from '@shared/types'
import { averageMelody, readMelody, showsAccent, beginning, heardFall } from '@engine/core/accent'
import { sameSound, asSaid } from '@engine/text/said'
import { saidPhrase, voiceStyle } from '@shared/voices'
import { recordingOf, spoken, takesGa, wordKey } from '@/dictionary/words'
import { play, playBytes, playTake } from '@/lessons/sound'
import { shifted } from '@shared/readings'
import { engine } from '@/lib/engine'
import { lineReadings } from '@/lib/readings'
import { frames, judged, needles, placeAt, withWordAccent, type WordPlace } from '@/lib/inlines'
import type { Clip } from '@/lib/lessons'
import { decodeWav } from '@/lib/words'
import { useApp } from '@/store/app'

export const SENTENCES = 3
/** Of a word that turns up in every other line, this many lines are looked at. */
const LOOK = 240
/** and the sound of this many */
const LISTEN = 12
/** Longer ones are hard to say in one go, in seconds and in kana. */
const LONGEST_SEC = 8
const LONGEST_LINE = 32

/** One place to say the word in. */
export interface Step {
  id: string
  where: 'alone' | 'particle' | 'sentence'
  text: string
  /** the whole sentence, and where the word is in it */
  line?: LineText
  place?: WordPlace
  /** the kana that are compared, and how many of them are the word's */
  kana: string[]
  own: number
  /** where it falls here; 0 = nowhere */
  accent: number
  /** real: a person; voice: the synthetic one; none: there is no recording, and the melody is the average of many words */
  source: 'real' | 'voice' | 'none'
  from: string
  meaning?: string
  original: number[] | null
  sec: number
  hear?: () => Promise<void>
}

const melodyOf = (c: Clip) => readMelody(c.curve.map((st, i) => ({ t: i * c.hop, st })), c.times.map(([start, end]) => ({ start, end })))
const VOICE = 'Synthetic voice, VOICEVOX Nemo'
const hasVoice = () => { const { voice } = useApp.getState(); return !!voice?.ok && voice.installed }
const style = () => voiceStyle(useApp.getState().settings.voiceStyle)

/** The word by itself, and with が when it takes one. */
export async function wordSteps(w: DictWord): Promise<Step[]> {
  const accent = w.accents[0]
  const clip = await recordingOf(w).catch(() => null)
  const one = async (ga: boolean): Promise<Step> => {
    const kana = [...w.morae, ...(ga ? ['が'] : [])]
    const step = { id: ga ? 'ga' : 'alone', where: ga ? 'particle' as const : 'alone' as const, text: w.word + (ga ? 'が' : ''), kana, own: w.morae.length, accent, sec: kana.length * 0.2 }
    if (!ga && clip) return { ...step, source: 'real', from: `Real recording from ${clip.source === 'wanikani' ? 'WaniKani' : 'Kanji alive'}`, original: melodyOf(clip), sec: clip.times[clip.times.length - 1][1] - clip.times[0][0], hear: () => play(clip) }
    if (hasVoice()) {
      try {
        const bytes = await window.yokuyo.voice.word(spoken(w, ga), style())
        const sound = decodeWav(bytes)
        const said = await engine.measureMelody(sound, kana)
        return { ...step, source: 'voice', from: VOICE, original: said?.fits ? said.heights : averageMelody(accent, kana.length), sec: sound.durationSec, hear: () => playBytes(bytes) }
      } catch (e) { console.error('The voice could not say the word', e) }
    }
    return { ...step, source: 'none', from: '', original: averageMelody(accent, kana.length) }
  }
  return takesGa(w) ? [await one(false), await one(true)] : [await one(false)]
}

/** The word in an analysed line, by its dictionary form and its reading. */
export async function wordIn(line: LineText, w: DictWord): Promise<WordPlace | null> {
  for (const [i, t] of line.tokens.entries()) {
    if (!t.moraCount || /^(助詞|助動詞|記号)$/.test(t.pos)) continue
    const place = placeAt(line, i)
    if (!place) continue
    const e = await engine.wordEntry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos })
    // はし in kana could be any of three words.
    if (e?.sure && wordKey(e.word) === wordKey(w)) return place
  }
  return null
}

interface Found { item: MediaItem; cue: Cue; line: LineText; place: WordPlace }
const isSynthetic = (item: MediaItem) => item.source.type === 'voice' || item.source.type === 'sample'
/** Whether a take can be held against this sentence: the speaker's accent has to be readable. That of the synthetic voice is known. */
const readable = (s: Step) => { const n = judged(s.own, s.kana.length); return !!n && !!s.original && (s.source === 'voice' || showsAccent(beginning(s.original, n), heardFall(s.accent, n))) }

async function listen({ item, cue, line, place }: Found): Promise<Step | null> {
  const from = Math.max(0, cue.start - 0.5)
  const around = await engine.loadSamples(item.analysisUrl, from, cue.end + 0.5)
  const samples = around.slice(Math.round((cue.start - from) * 16000), Math.round((cue.end - from) * 16000))
  const local = await engine.analyzeSamples(around, 16000)
  const track: PitchTrack = { ...local, startSec: from + local.startSec }
  const { points } = engine.toSemitones(track, cue.start, cue.end)
  const times = await engine.placeMorae(line, track, cue.start, cue.end, cue.words, samples)
  const original = readMelody(points, times.slice(place.mora, place.mora + place.kana.length))
  if (!original) return null
  const sound: Recording = { samples, sampleRate: 16000, durationSec: samples.length / 16000, peak: samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0) }
  const synthetic = isSynthetic(item)
  return {
    id: `${item.id}/${cue.id}`, where: 'sentence', text: line.text, line, place, kana: place.kana, own: place.own, accent: place.drop,
    source: synthetic ? 'voice' : 'real', from: synthetic ? `Synthetic voice, from “${item.title}”` : `From “${item.title}”`, original, sec: sound.durationSec, hear: () => playTake(sound, true),
  }
}

/** Lines of the library with the word in them. Short ones come first, real voices before synthetic ones, and those in which the speaker's accent can be read. */
async function fromLibrary(w: DictWord, signal: AbortSignal): Promise<{ readable: Step[]; others: Step[] }> {
  const wanted = needles(w)
  const items = [...useApp.getState().items].filter((i) => !i.watchOnly).sort((a, b) => Number(isSynthetic(a)) - Number(isSynthetic(b)) || (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))
  const found: Found[] = []
  const seen = new Set<string>()
  let looked = 0
  for (const item of items) {
    const track = item.subtitles.find((t) => t.id === item.activeSubtitleId && /^(ja|und)/.test(t.lang)) ?? item.subtitles.find((t) => t.lang.startsWith('ja'))
    if (!track || looked >= LOOK) continue
    const cues = await window.yokuyo.subtitles.cues(item.id, track.id).catch((): Cue[] => [])
    for (const cue of cues) {
      signal.throwIfAborted()
      const text = cue.text.replace(/\s*\n\s*/g, ' ').trim()
      if (looked >= LOOK || seen.has(text) || cue.end - cue.start < 0.5 || cue.end - cue.start > LONGEST_SEC || !wanted.some((n) => text.includes(n))) continue
      looked++
      seen.add(text)
      const own = lineReadings(cue)
      const read = await engine.analyzeText(text, false, own && shifted(own, cue.text.length - cue.text.trimStart().length, text))
      const line = cue.said ? asSaid(read, cue.said) : read
      if (line.morae.length > LONGEST_LINE) continue
      const place = await wordIn(line, w)
      // The word with nothing around it is no sentence.
      if (place && line.morae.length >= place.kana.length + 2) found.push({ item, cue, line, place })
    }
  }
  const order = (f: Found) => Number(isSynthetic(f.item)) * 1000 + f.line.morae.length
  const good: Step[] = [], others: Step[] = []
  for (const f of found.sort((a, b) => order(a) - order(b)).slice(0, LISTEN)) {
    signal.throwIfAborted()
    const step = await listen(f).catch((e: unknown) => { console.error('A line could not be read', e); return null })
    if (step) (readable(step) ? good : others).push(step)
    if (good.length >= SENTENCES) break
  }
  return { readable: good, others }
}

/** Sentences of the synthetic voice, with the word's accent from the dictionary. */
async function fromVoice(w: DictWord, wanted: number, signal: AbortSignal): Promise<Step[]> {
  const out: Step[] = []
  for (const f of frames(w)) {
    signal.throwIfAborted()
    if (out.length >= wanted) break
    try {
      const [read] = await window.yokuyo.voice.read(f.text, style())
      const text = await engine.analyzeText(f.text)
      let at = 0
      const token = text.tokens.findIndex((t) => { const here = at === f.at && t.surface === w.word; at += t.surface.length; return here })
      if (token < 0) continue
      const before = asSaid(text, read.phrases.flatMap((p) => saidPhrase(p.morae, p.accent)))
      const { moraStart, moraCount } = before.tokens[token]
      if (!sameSound(w.morae, before.morae.slice(moraStart, moraStart + moraCount).map((m) => m.kana))) continue
      const accents = withWordAccent(read, moraStart, moraCount, w.accents[0])
      if (!accents) continue
      const { wav, cue } = await window.yokuyo.voice.sentence(f.text, style(), [accents])
      const line = asSaid(text, cue.said ?? [])
      const place = placeAt(line, token)
      if (!place || place.drop !== w.accents[0]) continue
      const whole = decodeWav(wav)
      const cut = (a: number, b: number) => whole.samples.slice(Math.max(0, Math.round(a * whole.sampleRate)), Math.round(b * whole.sampleRate))
      const said = await engine.measureMelody({ ...whole, samples: cut(cue.start - 0.1, cue.end + 0.1) }, place.kana, { line, from: place.mora })
      if (!said?.heights.length) continue
      out.push({ id: `voice/${out.length}`, where: 'sentence', text: f.text, meaning: f.meaning, line, place, kana: place.kana, own: place.own, accent: place.drop, source: 'voice', from: VOICE, original: said.heights, sec: cue.end - cue.start, hear: () => playBytes(wav) })
    } catch (e) { console.error('The voice could not say a sentence', e) }
  }
  return out
}

/** Up to three sentences: lines of the library, and then what the synthetic voice can add. */
export async function sentenceSteps(w: DictWord, signal: AbortSignal): Promise<Step[]> {
  const own = await fromLibrary(w, signal)
  // A line in which the speaker hardly shows the accent can only be compared by eye and ear, so one of them is enough when the voice can say more.
  const steps = [...own.readable, ...(hasVoice() ? own.others.slice(0, 1) : own.others)].slice(0, SENTENCES)
  const more = steps.length < SENTENCES && hasVoice() ? await fromVoice(w, SENTENCES - steps.length, signal) : []
  return [...steps, ...more]
}
