import type { Cue, CueWord } from '@shared/types'
import { cleanCueText } from '../subtitles/clean'
import { phrasesFromWords } from '../subtitles/phrases'

/** A stretch of speech: where it is in the file, and where it is in the shortened sound that Whisper was given. */
export interface Speech { start: number; end: number; cutStart: number; cutEnd: number }
export interface HeardWord extends CueWord { /** how sure Whisper is, 0..1 */ p: number }
/** What Whisper made of a recording. Kept next to the item, so that a second use costs nothing. */
export interface Transcript { version: 1; words: HeardWord[]; speech: Speech[] }

interface JsonToken { text: string; p?: number; t_dtw?: number; offsets?: { from: number; to: number } }
interface JsonOutput { transcription?: { text: string; offsets: { from: number; to: number }; tokens?: JsonToken[] }[] }

/** whisper.cpp says on stderr which parts it kept; the token times in its JSON count only those. */
export function speechLine(line: string): Speech | undefined {
  const m = /vad_segment_info: orig_start: ([\d.]+), orig_end: ([\d.]+), vad_start: ([\d.]+), vad_end: ([\d.]+)/.exec(line)
  return m ? { start: +m[1], end: +m[2], cutStart: +m[3], cutEnd: +m[4] } : undefined
}

/** From the shortened sound back to the file. A time in a cut-out pause moves to the nearer edge. */
export function toFileTime(t: number, speech: Speech[]): { t: number; part: number } {
  if (!speech.length) return { t, part: -1 }
  let lo = 0
  let hi = speech.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (speech[mid].cutEnd < t) lo = mid + 1
    else hi = mid
  }
  const s = speech[lo]
  const before = speech[lo - 1]
  if (t < s.cutStart && before && t - before.cutEnd < s.cutStart - t) return { t: before.end, part: lo - 1 }
  return { t: s.start + Math.min(Math.max(0, t - s.cutStart), s.end - s.start), part: lo }
}

/** Sentences Whisper learned from the ends of videos and writes over music or noise. */
const PHANTOM = /^(?:ご視聴|ご清聴|最後までご視聴)(?:いただき)?ありがとうございま(?:した|す)|^チャンネル登録|^(?:字幕|翻訳)(?:作成|提供)?(?:者|by)|^お疲れ様でした$|^おやすみなさい$/
const plain = (s: string): string => s.replace(/[\s\p{P}\p{S}]/gu, '')

/** Words with their times in the file, without the lines Whisper makes up. */
export function readTranscript(json: unknown, speech: Speech[]): Transcript {
  const words: HeardWord[] = []
  let last = ''
  let repeats = 0
  for (const seg of (json as JsonOutput)?.transcription ?? []) {
    const tokens = (seg.tokens ?? []).filter((t) => t.text && !/^\s*(?:\[_[A-Z]+_.*\]|<\|.*\|>)\s*$/.test(t.text) && !t.text.includes('\ufffd'))
    const said = plain(tokens.map((t) => t.text).join(''))
    if (!said) continue
    const sure = tokens.reduce((a, t) => a + (t.p ?? 1), 0) / tokens.length
    repeats = said === last ? repeats + 1 : 0
    last = said
    // Stuck on one sentence, or a farewell nobody said.
    if (repeats >= 2 || sure < 0.25 || (PHANTOM.test(said) && sure < 0.6)) continue
    for (const t of tokens) {
      // The attention of the model says when a token is over. Its other times are a guess from the volume.
      const exact = t.t_dtw !== undefined && t.t_dtw >= 0
      const end = toFileTime(exact ? t.t_dtw! / 100 : (t.offsets?.to ?? seg.offsets.to) / 1000, speech)
      const before = words.at(-1)
      const start = exact ? undefined : toFileTime((t.offsets?.from ?? seg.offsets.from) / 1000, speech).t
      // So a word starts where the one before it is over, or with the speech when a pause lies between them.
      const from = start ?? Math.max(before?.end ?? 0, speech[end.part]?.start ?? 0, end.t - 1.5)
      words.push({ text: t.text, start: Math.max(from, before?.start ?? 0), end: end.t, p: t.p ?? 1 })
    }
  }
  for (const w of words) w.end = Math.max(w.end, w.start + 0.02)
  const ms = (t: number): number => Math.round(t * 1000) / 1000
  return { version: 1, words: words.map((w) => ({ text: w.text, start: ms(w.start), end: ms(w.end), p: Math.round(w.p * 100) / 100 })), speech }
}

/** Lines a person can say in one breath, from edge to edge of the speech they are in. */
export function linesFrom({ words, speech }: Transcript): Cue[] {
  if (!words.length) return []
  const lines = phrasesFromWords([{ start: words[0].start, end: words.at(-1)!.end, text: '', words: words.map(({ text, start, end }) => ({ text, start, end })) }])
  const ms = (t: number): number => Math.round(t * 1000) / 1000
  const out: Cue[] = []
  lines.forEach((l, i) => {
    const text = cleanCueText(l.text)
    if (!text) return
    const inside = (t: number) => speech.find((s) => t >= s.start - 0.05 && t <= s.end + 0.05)
    const first = inside(l.start)
    const lastWord = l.words!.at(-1)!
    const end = inside(lastWord.start)
    const before = lines[i - 1]
    const after = lines[i + 1]
    // Whisper times a word a little late and never says where the last one ends; the edges of the speech do.
    const from = first && !(before && before.words!.at(-1)!.start >= first.start) ? Math.min(l.start, first.start) : l.start
    const to = end && !(after && after.start <= end.end) ? Math.max(l.end, end.end + 0.1) : after ? Math.min(Math.max(l.end, l.start + 0.3), Math.max(after.start, l.start + 0.3)) : l.end
    const start = Math.max(0, from - 0.05, out.at(-1)?.end ?? 0)
    if (to - start < 0.15) return
    out.push({ id: `w${Math.round(start * 1000)}`, start: ms(start), end: ms(to), text, words: l.words!.filter((w) => w.text.trim()).map((w) => ({ text: w.text, start: ms(Math.max(start, w.start)), end: ms(Math.max(start, w.end)) })) })
  })
  return out
}

/** Pairs of equal characters in the same order, as many as possible. */
function matches(a: string[], b: string[]): [number, number][] {
  const w = b.length + 1
  const best = new Uint16Array((a.length + 1) * w)
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1])
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.push([i++, j++])
    else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++
    else j++
  }
  return out
}

/** Gives lines that came without word times the times Whisper heard. The text of a line never changes. */
export function timeWords(cues: Cue[], heard: HeardWord[]): { cues: Cue[]; timed: number } {
  let timed = 0
  let from = 0
  const out = cues.map((cue) => {
    while (from < heard.length && heard[from].start < cue.start - 0.6) from++
    if (cue.words?.length) return cue
    const near: HeardWord[] = []
    for (let i = from; i < heard.length && heard[i].start < cue.end + 0.3; i++) near.push(heard[i])
    const text = [...cue.text].flatMap((c, at) => (plain(c) ? [{ c: c.normalize('NFKC'), at }] : []))
    const chars = near.flatMap((w, word) => [...w.text].filter(plain).map((c, k) => ({ c: c.normalize('NFKC'), word, first: k === 0 })))
    if (text.length < 2 || !chars.length || text.length > 400 || chars.length > 800) return cue
    const pairs = matches(text.map((t) => t.c), chars.map((c) => c.c))
    if (pairs.length < text.length * 0.6) return cue
    // A word counts where its first character is; the letters after it belong to it until the next one starts.
    const starts = pairs.filter(([, b]) => chars[b].first).map(([a, b]) => ({ a, t: near[chars[b].word].start })).filter((s) => s.t >= cue.start - 0.15 && s.t < cue.end)
    if (starts.length < 2) return cue
    timed++
    const letters = [...cue.text]
    const words = starts.map((s, i): CueWord => ({
      text: letters.slice(text[s.a].at, i + 1 < starts.length ? text[starts[i + 1].a].at : undefined).join(''),
      start: Math.max(cue.start, s.t), end: Math.min(cue.end, Math.max(s.t + 0.02, starts[i + 1]?.t ?? cue.end)),
    }))
    return { ...cue, words }
  })
  return { cues: out, timed }
}
