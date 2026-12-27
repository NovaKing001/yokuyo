import type { FuriganaPart } from '@shared/types'
import { isKana, toHira } from './kana'

const KANJI = /[\p{Script=Han}々〆ヶヵ0-9０-９A-Za-zＡ-Ｚａ-ｚ%％.,．，]/u
/** Puts ruby only over the parts that aren't kana: 食べる → 食(た) べる. */
export function furigana(surface: string, reading: string): FuriganaPart[] {
  if (!reading || isKana(surface) || toHira(surface) === reading) return [{ text: surface }]
  const runs: { text: string; kana: boolean }[] = []
  for (const c of surface) {
    const kana = !KANJI.test(c), last = runs[runs.length - 1]
    if (last && last.kana === kana) last.text += c
    else runs.push({ text: c, kana })
  }
  // Fit the runs to the reading: kana must match literally, each other run takes at least one kana per character if possible.
  const fit = (r: number, at: number, perChar: boolean): string[] | null => {
    if (r === runs.length) return at === reading.length ? [] : null
    const { text, kana } = runs[r]
    if (kana) {
      const h = toHira(text)
      if (!reading.startsWith(h, at)) return null
      const rest = fit(r + 1, at + h.length, perChar)
      return rest && [h, ...rest]
    }
    for (let n = perChar ? [...text].length : 1; at + n <= reading.length; n++) {
      const rest = fit(r + 1, at + n, perChar)
      if (rest) return [reading.slice(at, at + n), ...rest]
    }
    return null
  }
  const got = fit(0, 0, true) ?? fit(0, 0, false)
  if (!got) return [{ text: surface, ruby: reading }]
  return runs.map((x, i) => (x.kana ? { text: x.text } : { text: x.text, ruby: got[i] }))
}
