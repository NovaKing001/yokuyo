import type { LineText, TextToken, VoicePhrase, WordEntry } from '@shared/types'
import { sameSound } from '@engine/text/said'
import { splitMorae } from '@engine/text/kana'

/** A word that the synthetic voice says in another way than the dictionary. */
export type Dispute = { token: number; word: string } & (
  /** `both`: the dictionary knows the reading of the voice too, it is only not the one it would take here */
  | { kind: 'reading'; voice: string; book: string; both: boolean }
  /** where the pitch falls in the phrase, as VoicePhrase has it */
  | { kind: 'accent'; phrase: number; accent: number; word: string; marks: string }
)
export type Lookup = (t: TextToken, reading: string) => Promise<WordEntry | null>

const inflects = (t: TextToken) => t.pos === '動詞' || t.pos === '形容詞'
const leans = (t: TextToken) => /^(助詞|助動詞)$/.test(t.pos)

/**
 * Only what the dictionary can really tell: the readings of words with kanji, and the accents of words that stand on their own
 * at the start of a phrase. Verbs, adjectives and compounds change their accent with what follows, so nothing is said about them.
 *
 * `book`: the line as the dictionary reads it. `voice`: the same tokens as the voice says them, see asSaid.
 */
export async function disputes(book: LineText, voice: LineText, phrases: VoicePhrase[], accents: number[], look: Lookup): Promise<Dispute[]> {
  const starts = phrases.reduce<number[]>((all, p) => [...all, all[all.length - 1] + p.morae.length], [0])
  const found = await Promise.all(voice.tokens.map(async (said, k): Promise<Dispute[]> => {
    const own = book.tokens[k]
    if (!own?.moraCount || !said.moraCount) return []
    const kana = (l: LineText, t: TextToken) => l.morae.slice(t.moraStart, t.moraStart + t.moraCount).map((m) => m.kana)
    if (/\p{Script=Han}/u.test(own.surface) && !sameSound(kana(book, own), kana(voice, said))) {
      // 何 is なに or なん by what follows, and never by choice.
      const entry = own.surface === '何' ? null : await look(own, said.reading)
      const both = !!entry && (entry.word.word === own.surface || !!entry.word.also?.includes(own.surface)) && sameSound(entry.word.morae, splitMorae(said.reading))
      return [{ token: k, kind: 'reading', word: own.surface, voice: said.reading, book: own.reading, both }]
    }
    if (inflects(own) || !/^(名詞|副詞|感動詞|接続詞|連体詞)$/.test(own.pos)) return []
    const phrase = starts.indexOf(said.moraStart)
    const inPhrase = phrases[phrase]
    if (!inPhrase || said.moraCount > inPhrase.morae.length) return []
    const end = starts[phrase + 1]
    if (voice.tokens.some((t, i) => i > k && t.moraCount && t.moraStart < end && !leans(t))) return []
    const n = said.moraCount
    const size = inPhrase.morae.length
    const entry = await look(own, own.reading)
    if (!entry?.sure || entry.word.morae.length !== n) return []
    const fall = accents[phrase] < size ? accents[phrase] : 0
    // Nothing follows, so a fall after the last kana can't be heard, and の takes it away.
    const next = voice.tokens[k + 1]
    const open = size === n || next?.surface === 'の'
    const same = entry.word.accents.some((a) => (a === n && open ? 0 : a) === (fall > n ? 0 : fall === n && open ? 0 : fall))
    if (same) return []
    const right = entry.word.accents[0]
    const accent = right === 0 || (right === n && open) ? size : right
    return [{ token: k, kind: 'accent', word: own.surface, phrase, accent, marks: inPhrase.morae.map((m, i) => (i + 1 === accent && accent < size ? `${m}＼` : m)).join('') }]
  }))
  return found.flat()
}

/** Writes a word of one sentence in kana. `sentences`: as the voice split the text. Null when the text is no longer the same. */
export function writeInKana(text: string, sentences: string[], sentence: number, line: LineText, token: number, kana: string): string | null {
  const all = text.normalize('NFC')
  let from = 0
  for (let i = 0; i <= sentence; i++) {
    const at = all.indexOf(sentences[i], from)
    if (at < 0) return null
    from = i === sentence ? at : at + sentences[i].length
  }
  const at = from + line.tokens.slice(0, token).reduce((n, t) => n + t.surface.length, 0)
  const { surface } = line.tokens[token]
  return all.startsWith(surface, at) ? all.slice(0, at) + kana + all.slice(at + surface.length) : null
}
