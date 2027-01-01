/** Which word the pop-up would open at each token of a line, so that the line can show the status of just that word. */
import type { LineText, OpensAt, ScanWord } from '@shared/types'
import { KANJI } from './readings'
import type { WordIndex } from './lookup'
import { scanLine } from './scan'

const slim = ({ from, to, word, entry, whole, of, about }: ScanWord): OpensAt => ({
  from, to, word, ...(about ? { about: { words: about.words.map(slim), only: about.only } } : {}), ...(whole ? { whole } : {}), ...(of ? { of } : {}),
  ...(entry ? { entry: { word: entry.word.word, ...(entry.word.also ? { also: entry.word.also } : {}), ...(entry.guess ? { guess: true } : {}), ...(entry.word.meaning ? {} : { bare: true }) } } : {}),
})
/** For each token what could be opened, the first choice first. Words without an entry may be in an added dictionary, so they stay in the list. */
export function opensIn(line: LineText, index: WordIndex): OpensAt[][] {
  let at = 0
  return line.tokens.map((t) => {
    const scans = scanLine(line, at, index)
    at += t.surface.length
    const out: OpensAt[] = []
    for (const s of scans) {
      if (!s.whole && !s.entry && !KANJI.test(s.word)) continue
      out.push(slim(s))
      // A phrase without a status takes the one of what comes after it, down to the word. Nothing more is needed then.
      if (s.entry && !s.whole && !s.about) break
    }
    return out
  })
}
