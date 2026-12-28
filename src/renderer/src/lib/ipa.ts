import type { LineText } from '@shared/types'
import { ipaOf } from '@engine/text/ipa'

/** A whole line in IPA, a space between words and | at a pause. */
export function lineIpa({ tokens, morae }: LineText): string {
  const parts: string[] = []
  let run: typeof tokens = []
  const flush = () => {
    if (!run.length) return
    const from = run[0].moraStart, last = run[run.length - 1], to = last.moraStart + last.moraCount
    // A vowel at the start of a word is a sound of its own, and so is the う that ends a verb (思う); the う of 行こう is not.
    const apart = run.flatMap((t) => [
      ...(t.pos === '助動詞' ? [] : [t.moraStart - from]),
      ...(t.pos === '動詞' && t.moraCount > 1 && /う$/.test(t.surface) && /う$/.test(t.dictionaryForm ?? '') ? [t.moraStart + t.moraCount - 1 - from] : []),
    ])
    const ipa = ipaOf(morae.slice(from, to).map((m) => m.kana), apart)
    parts.push(run.map((t) => ipa.slice(t.moraStart - from, t.moraStart - from + t.moraCount).join('')).join(' '))
    run = []
  }
  for (const t of tokens) { if (t.moraCount) run.push(t); else if (/[、。，．,.!?！？…]/.test(t.surface)) flush() }
  flush()
  return parts.join(' | ')
}
