import type { LineText, SaidMora } from '@shared/types'
import { MAX_TEXT, saidPhrase, voiceStyle } from '@shared/voices'
import { asSaid, sameSound } from '@engine/text/said'
import { splitMorae } from '@engine/text/kana'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'
import type { Said } from './speak'

type Ruby = Said['kana'][number]
/** A sentence as the voice cut and read the text. */
export interface VoiceLine { text: string; line: LineText; said: SaidMora[] }
const KANA = /^[ぁ-ゖァ-ヺー]+$/

/** The furigana that say another word than the voice would. */
export function misread(text: string, kana: Ruby[], lines: VoiceLine[]): Ruby[] {
  const out: Ruby[] = []
  let from = 0
  for (const { text: own, line, said } of lines) {
    const at = text.indexOf(own, from)
    if (at < 0) continue
    from = at + own.length
    const voice = asSaid(line, said)
    const mine = kana.filter((k) => KANA.test(k.ruby) && k.from >= at && k.to <= from)
    const starts: number[] = []
    let sum = at
    for (const t of line.tokens) { starts.push(sum); sum += t.surface.length }
    const seen = new Set<Ruby>()
    for (const k of mine) {
      if (seen.has(k)) continue
      // All words that a reading reaches into, and all the readings in those.
      const end = (i: number) => starts[i] + line.tokens[i].surface.length
      let a = line.tokens.findIndex((_, i) => k.from < end(i))
      if (a < 0) continue
      let b = a
      const group = mine.filter((x) => {
        while (b + 1 < line.tokens.length && starts[b + 1] < x.to && (x === k || x.from < end(b))) b++
        return x.from < end(b) && x.to > starts[a]
      })
      group.forEach((x) => seen.add(x))
      let written = ''
      let pos = starts[a]
      for (const x of group) { written += text.slice(pos, x.from) + x.ruby; pos = x.to }
      written += text.slice(pos, end(b))
      const wanted = splitMorae(written)
      const heard = voice.tokens.slice(a, b + 1).flatMap((t) => voice.morae.slice(t.moraStart, t.moraStart + t.moraCount).map((m) => m.kana))
      // Kanji are left in it that the book gives no reading for: then only the voice can know the whole word.
      const whole = KANA.test(written.replace(/[^\p{L}\p{N}ー]/gu, ''))
      const same = whole ? sameSound(wanted, heard) : group.every((x) => heard.join('').includes(x.ruby))
      if (!same) out.push(...group)
    }
  }
  return out
}
export const inKana = (text: string, kana: Ruby[]): string =>
  [...kana].sort((a, b) => b.from - a.from).reduce((s, k) => s.slice(0, k.from) + k.ruby + s.slice(k.to), text)

/** How a sentence has to be written so that the voice reads it as the book does. */
export async function spokenText({ text, kana }: Pick<Said, 'text' | 'kana'>): Promise<string> {
  if (!kana.some((k) => KANA.test(k.ruby)) || text.length > MAX_TEXT) return text
  const read = await window.yokuyo.voice.read(text, voiceStyle(useApp.getState().settings.voiceStyle))
  const lines = await Promise.all(read.map(async (s) => ({ text: s.text, line: await engine.analyzeText(s.text), said: s.phrases.flatMap((p) => saidPhrase(p.morae, p.accent)) })))
  const out = inKana(text, misread(text, kana, lines))
  return out.length > MAX_TEXT ? text : out
}

/** In Anki's way of writing readings, with those of the book in place of the dictionary's. */
export function bookFurigana(line: LineText, kana: Ruby[]): string {
  let at = 0
  let out = ''
  let upTo = 0
  for (const t of line.tokens) {
    const end = at + t.surface.length
    const own = kana.filter((k) => k.from < end && k.to > at)
    if (own.length) {
      let pos = Math.max(at, upTo)
      for (const k of own) {
        if (k.from < pos) continue // begun in the word before
        out += `${line.text.slice(pos, k.from)} ${line.text.slice(k.from, k.to)}[${k.ruby}]`
        pos = k.to
      }
      if (pos < end) out += line.text.slice(pos, end)
      upTo = Math.max(pos, end)
    } else out += t.furigana.map((p) => (p.ruby ? ` ${p.text}[${p.ruby}]` : p.text)).join('')
    at = end
  }
  return out.trim()
}
