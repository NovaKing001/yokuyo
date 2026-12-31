import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { WordIndex } from '../../src/engine/text/lookup'
import { opensIn } from '../../src/engine/text/opens'
import { forgetOpened, keepOpened, lineLevels } from '../../src/renderer/src/lib/known'
import { wordsWith } from '../../src/renderer/src/lib/knownStop'
import { firstOf } from '../../src/renderer/src/lib/opens'
import type { KnownWords } from '../../src/shared/types'
import { root, textTools } from '../engine/helpers'

let index: WordIndex
beforeAll(() => { const [a, m] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()); index = new WordIndex(a, m) })
const words = (w: Partial<KnownWords>): KnownWords => ({ own: {}, asb: {}, asbBase: {}, anki: {}, ...w })
const opened = async (s: string, own: string[] = []) => { const line = analyzeLine(s, await textTools()); keepOpened(line, firstOf(line, opensIn(line, index), new Set(own), true)); return line }
const levels = async (s: string, w: Partial<KnownWords>, own?: string[]) => { const line = await opened(s, own); return line.tokens.map((t, i) => `${t.surface}${lineLevels(line, words(w))[i] ?? '-'}`).join(' ') }

describe('the status on a line is the one of the word that the pop-up opens', () => {
  it('and not the one of a piece that only asbplayer has', async () => {
    const asb = { してやる: 1, してやれなくて: 1, する: 5, やる: 5, 何: 5 } as const
    expect(await levels('何もしてやれなくて。', { asb, asbBase: { してやる: 1, 為る: 5 } })).toMatch(/し5 て5 やれ5 なく5 て5/)
    expect(await levels('確認されるのでは', { asb: { されるの: 1, する: 5, 確認: 5 } })).toMatch(/^確認5 さ5 れる5 の\S* で- は-$/)
  })
  it('goes by the spelling of the entry too', async () => {
    expect(await levels('水をくれる', { asb: { 呉れる: 3 } })).toMatch(/くれる3$/)
    expect(await levels('無実の証しだ', { asb: { 証: 4 } })).toMatch(/証し4/)
  })
  it('is one for a phrase that opens as one, and none until it is marked', async () => {
    expect(await levels('私たちは行く', { own: { 私: 5, 行く: 5 } })).toBe('私0 たち0 は- 行く5')
    expect(await levels('私たちは行く', { own: { 私たち: 4, 行く: 5 } })).toBe('私4 たち4 は- 行く5')
  })
  it('counts a phrase of an added dictionary only while that has it', async () => {
    const own = { 腹: 5, 括る: 5, 腹を括る: 2 } as const
    expect(await levels('腹を括る', { own })).toBe(await levels('腹を括る', { own }, []))
    expect(await levels('腹を括る', { own }, ['腹を括る'])).toBe('腹2 を2 括る2')
  })
  it('gives 書ける the status of 書く until it has its own, also when a dictionary opens it by itself', async () => {
    for (const own of [[], ['書ける']]) {
      expect(await levels('字が書ける', { own: { 字: 5, 書く: 3 } }, own)).toMatch(/書ける3$/)
      expect(await levels('字が書ける', { asb: { 書く: 3 } }, own)).toMatch(/書ける3$/)
    }
    expect(await levels('字が書ける', { own: { 書く: 3, 書ける: 1 } }, ['書ける'])).toMatch(/書ける1$/)
  })
  it('stops for the same words', async () => {
    const line = await opened('私たちは行く')
    expect(wordsWith(line, words({ own: { 私: 5, 行く: 5 } }), [0]).map((h) => h.names[0])).toEqual(['私たち'])
    forgetOpened()
  })
})
