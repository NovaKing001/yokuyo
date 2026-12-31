import { useMemo } from 'react'
import { useMissing, useOpened } from './missing'
import { useKnownWords } from './marks'
import type { FuriganaRule } from '@shared/furigana'
import type { LineText } from '@shared/types'
import { furiganaRules, statusWants, withRule } from '@/lib/furigana'
import { lineLevels, wordHeads } from '@/lib/known'
import { useApp } from '@/store/app'

/** For each token of a line whether its furigana shows. For Watch. Books have more ways to show it, and Practice shows it on every word. */
export function useFurigana(text: LineText | null | undefined): boolean[] {
  const { watchFurigana, furiganaByStatus, furiganaLevels, furiganaPlain, furiganaWords, knownWords } = useApp((s) => s.settings)
  const words = useKnownWords((s) => s.words)
  const missing = useMissing(text)
  const opened = useOpened(text)
  return useMemo(() => {
    if (!text || !watchFurigana) return []
    const heads = wordHeads(text)
    const rules = furiganaRules(text, furiganaWords, heads)
    const wants = furiganaByStatus && knownWords && words ? statusWants(text, heads, lineLevels(text, words, heads, missing && ((t) => !!missing(t))), { levels: furiganaLevels, plain: furiganaPlain }) : null
    return text.tokens.map((_, i) => (rules[i] ? rules[i] === 'always' : !wants || wants[i]))
  }, [text, watchFurigana, furiganaByStatus, furiganaLevels, furiganaPlain, furiganaWords, knownWords, words, missing, opened])
}

export async function setFurigana(forms: string[], rule: FuriganaRule | undefined): Promise<void> {
  const { settings, set, fail } = useApp.getState()
  try { await set({ furiganaWords: withRule(settings.furiganaWords, forms, rule) }) } catch (e) { fail(e) }
}
/** Whether furigana is off altogether on this page, so that no choice for a word could be seen. */
export const furiganaOff = (): boolean => { const { route, settings } = useApp.getState(); return route.name === 'read' ? settings.bookFurigana === 'none' : !settings.watchFurigana }
