import type { LineText } from '@shared/types'
import { splitSentences } from '@shared/sentences'
import { engine } from '@/lib/engine'

/** Characters the engine gets at once. That takes it about a twentieth of a second, so a word that is looked up meanwhile hardly waits. */
export const BATCH = 2000

/** Whole sentences up to the size of a batch. */
export function pieces(text: string): string[] {
  if (text.length <= BATCH) return [text]
  const out: string[] = []
  let from = 0
  let to = 0
  for (const s of splitSentences(text)) {
    if (s.to - from > BATCH) { out.push(text.slice(from, to)); from = to }
    to = s.to
  }
  out.push(text.slice(from))
  return out
}
export function joinTexts(parts: LineText[]): LineText {
  if (parts.length === 1) return parts[0]
  const out: LineText = { text: '', tokens: [], morae: [] }
  for (const { text, tokens, morae } of parts) {
    const [token, mora] = [out.tokens.length, out.morae.length]
    out.text += text
    for (const t of tokens) out.tokens.push({ ...t, moraStart: t.moraStart + mora })
    for (const m of morae) out.morae.push({ ...m, tokenIndex: m.tokenIndex + token })
  }
  return out
}
/** A block of a book, which can be as long as its writer liked. */
export async function analyzeBlock(text: string, aside?: boolean): Promise<LineText> {
  const parts: LineText[] = []
  for (const p of pieces(text)) parts.push(await engine.analyzeText(p, aside))
  return joinTexts(parts)
}
