import { describe, expect, it } from 'vitest'
import type { Cue, LineText, MoraTiming, TakeMeta } from '../../src/shared/types'
import { analyzeLine } from '../../src/engine/text/analyze'
import { canCut, charsOf, cutsAround, knownAgain, mergeCues, splitCue, timeOfCut } from '../../src/renderer/src/lib/lines'
import { intoPhrases, type Ears } from '../../src/renderer/src/lib/phrasing'
import { textTools } from '../engine/helpers'

const read = async (text: string) => analyzeLine(text, await textTools())
/** Every kana takes 0.1 s, a comma 0.4 s. */
const say = (line: LineText, start = 0): MoraTiming[] => {
  let t = start
  return line.tokens.flatMap((tok) => {
    if (tok.surface === '、') t += 0.4
    return Array.from({ length: tok.moraCount }, () => { t += 0.1; return { start: t - 0.1, end: t } })
  })
}
const texts = (cues: Cue[]) => cues.map((c) => c.text)

describe('splitting by hand', () => {
  const text = 'はい、というわけで今回はですね。'
  it('offers places between words, not next to marks that belong to them', () => {
    expect([...text].map((_, i) => i).filter((i) => !canCut(text, i))).toEqual([0, 2, 15])
    expect(canCut('「雨」です', 1)).toBe(false)
  })
  it('cuts in the pause, and leaves the silence out', async () => {
    const line = await read(text)
    const cue: Cue = { id: 'a', start: 0, end: 2.4, text }
    const cut = timeOfCut(cue, 3, { text: line, timings: say(line) })
    expect(cut.end).toBeCloseTo(0.32)
    expect(cut.start).toBeCloseTo(0.48)
    const lines = splitCue(cue, [{ char: 9, by: 0.05 }, { char: 3, by: 0 }], { text: line, timings: say(line) })
    expect(texts(lines)).toEqual(['はい、', 'というわけで', '今回はですね。'])
    expect(lines[0].start).toBe(0)
    expect(lines[2].end).toBe(2.4)
    expect(lines[2].start).toBeCloseTo(timeOfCut(cue, 9, { text: line, timings: say(line) }).start + 0.05)
    expect(new Set(lines.map((l) => l.id)).size).toBe(3)
  })
  it('keeps lines in order however far a cut is moved', () => {
    const lines = splitCue({ id: 'a', start: 1, end: 2, text: 'あいう' }, [{ char: 1, by: 9 }, { char: 2, by: -9 }], { text: null, timings: [] })
    for (const l of lines) expect(l.end - l.start).toBeGreaterThan(0.09)
    expect(lines[0].start).toBe(1)
    expect(lines[2].end).toBe(2)
  })
  it('shares out the words, also when a cut goes through one', () => {
    const cue: Cue = { id: 'a', start: 0, end: 4, text: 'はい、雨がふる', words: [{ text: 'はい、雨', start: 0, end: 2 }, { text: 'がふる', start: 2, end: 4 }] }
    const [a, b] = splitCue(cue, [{ char: 3, by: 0 }], { text: null, timings: [] })
    expect(a.words!.map((w) => w.text)).toEqual(['はい、'])
    expect(b.words!.map((w) => w.text)).toEqual(['雨', 'がふる'])
    expect(b.words![0].start).toBeGreaterThanOrEqual(a.words![0].end)
    expect(b.words![1]).toEqual(cue.words![1])
  })
  it('makes picked words a line of their own', async () => {
    const line = await read(text)
    const i = line.tokens.findIndex((t) => t.surface === '今回')
    expect(charsOf(line, { from: i, to: i })).toEqual([9, 11])
    expect(cutsAround(text, 9, 11).map((c) => c.char)).toEqual([9, 11])
    expect(cutsAround(text, 0, 2).map((c) => c.char)).toEqual([3])
    expect(cutsAround(text, 9, 15)).toHaveLength(1)
  })
  it('splits a line without text in the middle', () => {
    expect(splitCue({ id: 'a', start: 2, end: 4, text: '' }, [{ char: 0, by: 0.5 }], { text: null, timings: [] }).map((c) => [c.start, c.end])).toEqual([[2, 3.5], [3.5, 4]])
  })
  it('joins lines, and knows an old line again', () => {
    const cue: Cue = { id: 'old', start: 0, end: 4, text: 'はい、雨がふる' }
    const parts = splitCue(cue, [{ char: 3, by: 0 }], { text: null, timings: [] })
    const joined = mergeCues(parts, 0)
    expect(joined).toHaveLength(1)
    expect(joined[0]).toMatchObject({ start: 0, end: 4, text: cue.text })
    expect(mergeCues(parts, 1)).toBe(parts)
    const take = { cueId: 'old', cueText: cue.text, cueStart: 0, cueEnd: 4 } as TakeMeta
    expect(knownAgain(joined, parts, [take])[0].id).toBe('old')
    expect(knownAgain(parts, [cue], [take]).map((c) => c.id)).not.toContain('old')
  })
})

describe('natural phrases', () => {
  /** As if the voice said the lines one after the other, with a pause wherever `pauses` says so */
  const ears = (pauses: string[]): Ears => ({
    read,
    align: async (line, start) => {
      let t = start
      let head = ''
      return line.tokens.flatMap((tok) => {
        if (pauses.some((p) => head.endsWith(p))) t += 0.35
        head += tok.surface
        return Array.from({ length: tok.moraCount }, () => { t += 0.13; return { start: t - 0.13, end: t } })
      })
    },
  })
  const cues = (...t: string[]) => {
    let at = 0
    return t.map((text, i): Cue => { const start = at; at += [...text].length * 0.17; return { id: `c${i}`, start, end: at, text } })
  }
  it('ends lines with the sentences and mends words that were torn apart', async () => {
    const out = await intoPhrases(cues('はいというわけで今回はですねインテリアから口添削となっておりますテーマはですね', '普通の家でも高級感を出すコーディネートということでやっていきたいと思いますそれでは行ってみ', 'ましょうはいというわけでねいつものようにインスタのストーリーズで こんな募集をしてみました添削アドバイス募集。'), ears(['ですね', 'ます', 'ましょう']))
    const got = texts(out)
    expect(got.join('').replace(/\s/g, '')).toBe('はいというわけで今回はですねインテリアから口添削となっておりますテーマはですね普通の家でも高級感を出すコーディネートということでやっていきたいと思いますそれでは行ってみましょうはいというわけでねいつものようにインスタのストーリーズでこんな募集をしてみました添削アドバイス募集。')
    expect(got.some((t) => t.endsWith('なっております'))).toBe(true)
    expect(got.some((t) => t.endsWith('行ってみましょう'))).toBe(true)
    expect(got.some((t) => t.endsWith('思います'))).toBe(true)
    out.forEach((c, i) => { expect(c.end).toBeGreaterThan(c.start); if (i) expect(c.start).toBeGreaterThanOrEqual(out[i - 1].end - 1e-6) })
  })
  it('leaves good lines as they are, takes and all', async () => {
    const good = cues('それで今回選ばれた方はこちらの方です。', '夫婦プラス0歳の娘の3人暮らしです。')
    expect(await intoPhrases(good, ears([]))).toEqual(good)
  })
  it('keeps set phrases whole and hears where a sentence ends', async () => {
    const out = texts(await intoPhrases(cues('なんか変な気がする何から手をつけたらいいかわからないという方へアドバイスをします'), ears([])))
    expect(out[0]).toBe('なんか変な気がする')
    expect(out.join('|')).not.toMatch(/たら\|いい|か\|わから/)
  })
  it('does not tear words apart in a run without pauses', async () => {
    const out = texts(await intoPhrases(cues('我が家のLDKのインテリアを添削していただきたく応募しました夫婦プラス0歳の娘の3人暮らしです1年前に注文住宅を建てたものの賃貸の時の家具をそのまま使っています'), ears([])))
    expect(out.length).toBeGreaterThan(2)
    for (const t of out) expect(t).not.toMatch(/^(?:を|が|は|に|て|ます|です|い|した)/)
  })
})
