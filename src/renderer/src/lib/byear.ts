import type { LineText, MoraResult, WordRange } from '@shared/types'
import type { Heard } from './heard'

/**
 * Words of the line that did not come through, as token indexes.
 * What Whisper heard decides when it is there; without it only kana the recording has no sound for are known.
 * Null while there is nothing to go by.
 */
export function missedWords(text: LineText, morae: MoraResult[], heard?: Heard): Set<number> | null {
  const caught = heard?.state === 'done' ? heard.caught : null
  if (heard?.state === 'listening') return null
  const out = new Set<number>()
  text.tokens.forEach((t, i) => {
    if (!t.moraCount) return
    const own = Array.from({ length: t.moraCount }, (_, k) => t.moraStart + k)
    if (caught ? own.some((k) => !caught[k]) : own.every((k) => morae[k]?.verdict === 'missed')) out.add(i)
  })
  return out
}

/** Neighbouring missed words belong together: 食べ, まし and た are one gap in what was heard. */
export function gaps(text: LineText, missed: Set<number>): WordRange[] {
  const out: WordRange[] = []
  let open = false
  text.tokens.forEach((t, i) => {
    if (!missed.has(i)) { open = false; return }
    if (open) out[out.length - 1].to = i
    else out.push({ from: i, to: i })
    open = t.moraCount > 0
  })
  return out
}
