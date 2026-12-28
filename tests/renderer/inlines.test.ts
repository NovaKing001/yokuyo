import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DictWord, VoiceSentence } from '@shared/types'
import { averageMelody, judgeInSentence, measureInLine, showsAccent } from '@engine/core/accent'
import { answerFor, frames, heldText, heldUp, judged, needles, placeAt, settle, withWordAccent } from '@/lib/inlines'
import { WordTries } from '../../src/main/word-tries'
import { analyzeLine } from '../../src/engine/text/analyze'
import { FMAX_SPEECH } from '../../src/engine/core/track'
import { WordIndex } from '../../src/engine/text/lookup'
import { AME, KYO, textTools, trackOf, wav } from '../engine/helpers'

const line = async (text: string) => analyzeLine(text, await textTools())
const word = (w: Partial<DictWord>): DictWord => ({ word: '橋', kana: 'はし', morae: ['は', 'し'], accents: [2], kind: 'n', ...w })

describe('a word in a line', () => {
  const at = async (text: string, surface: string) => { const l = await line(text); const p = placeAt(l, l.tokens.findIndex((t) => t.surface === surface)); return p && [p.kana.join(''), p.own, p.drop] }
  it('comes with its particle and its endings', async () => {
    expect(await at(AME, '雨')).toEqual(['あめが', 2, 1])
    expect(await at('橋を渡ります。', '橋')).toEqual(['はしお', 2, 2])
    // a drop on the last kana is lost before の
    expect(await at('橋の端を歩かないでください。', '橋')).toEqual(['はしの', 2, 0])
    expect(await at('パンを食べた。', '食べ')).toEqual(['たべた', 3, 1])
    expect(await at('雨まで降った。', '雨')).toEqual(['あめま', 2, 1])
  })
  it('is no part of a longer word', async () => {
    const l = await line('大雨が降った。')
    expect(l.tokens.some((t) => t.surface === '雨')).toBe(false)
  })
  it('is looked for by its beginning when it can be inflected', () => {
    expect(needles(word({}))).toEqual(['橋', 'はし'])
    expect(needles(word({ word: '食べる', kana: 'たべる', kind: 'v' }))).toEqual(['食', 'たべ'])
    expect(needles(word({ word: 'コーヒー', kana: 'コーヒー' }))).toEqual(['コーヒー', 'こーひー'])
  })
  it('is told from others that are written alike', async () => {
    const [accents, meanings] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(`public/dict/${n}.txt.gz`)).toString())
    const index = new WordIndex(accents, meanings)
    const entry = async (text: string, surface: string) => { const t = (await line(text)).tokens.find((x) => x.surface === surface)!; const e = index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos }); return e && [e.word.word, e.word.kana, e.sure] }
    expect(await entry('橋を渡ります。', '橋')).toEqual(['橋', 'はし', true])
    expect((await entry('はしがある。', 'はし'))?.[2]).toBe(false)
    expect((await entry('パンを食べた。', '食べ'))?.slice(0, 2)).toEqual(['食べる', 'たべる'])
  })
  it('is judged up to four kana', () => {
    expect([judged(1, 1), judged(1, 2), judged(2, 3), judged(4, 5), judged(5, 6)]).toEqual([0, 2, 3, 4, 0])
  })
})

describe('sentences for the synthetic voice', () => {
  it('hold the word where they say', () => {
    for (const w of [word({}), word({ word: '食べる', kind: 'v' })]) for (const f of frames(w)) expect(f.text.slice(f.at, f.at + w.word.length)).toBe(w.word)
  })
  it('get the accent of the dictionary', () => {
    const say = (...phrases: [string, number][]): VoiceSentence => ({ text: '', phrases: phrases.map(([k, accent]) => ({ morae: [...k], accent })) })
    expect(withWordAccent(say(['ハシニ', 1], ['ツイテ', 3]), 0, 2, 2)).toEqual([2, 3])
    expect(withWordAccent(say(['ハシニ', 1], ['ツイテ', 3]), 0, 2, 0)).toEqual([3, 3])
    // the fall on です after a flat word stays
    expect(withWordAccent(say(['ツギワ', 2], ['アメデス', 3]), 3, 2, 0)).toEqual([2, 3])
    // run together with the word before, which falls
    expect(withWordAccent(say(['ツギワハシデス', 2]), 3, 2, 1)).toBeNull()
    expect(withWordAccent(say(['ツギワハシデス', 4]), 3, 2, 2)).toEqual([5])
  })
})

describe('the answer', () => {
  const flat = averageMelody(0, 3)!, first = averageMelody(1, 3)!
  it('is the accent of the word, and none where it can’t be judged', () => {
    expect(answerFor('particle', first, first, 1, 2, 3)).toEqual({ answer: 'right' })
    expect(answerFor('particle', flat, first, 1, 2, 3)).toEqual({ answer: 'wrong', heard: 0 })
    expect(answerFor('sentence', flat, first, 1, 2, 3)).toEqual({ answer: 'wrong', heard: 0 })
    expect(answerFor('alone', Array(20).fill(0), Array(20).fill(0), 1, 5, 5)).toEqual({ answer: 'none' })
    // 橋 alone is like 端
    expect(answerFor('alone', averageMelody(0, 2)!, averageMelody(0, 2)!, 2, 2, 2)).toEqual({ answer: 'right' })
  })
  it('is left out when the speaker hardly shows the accent', () => {
    const timid = first.map((v) => v * 0.05)
    expect(showsAccent(timid, 1)).toBe(false)
    expect(answerFor('sentence', first, timid, 1, 2, 3)).toEqual({ answer: 'none' })
  })
  it('knows the accent of a synthetic original, however late it falls', () => {
    const late = [-1.9, -1.9, -0.6, 0.4, 1.3, 2.1, 2.3, 1.7, 0.9, -0.2, -1.1, -3]
    expect(answerFor('sentence', first, late, 1, 2, 3)).toEqual({ answer: 'none' })
    expect(answerFor('sentence', flat, late, 1, 2, 3, true).answer).not.toBe('right')
    expect(answerFor('sentence', late, late, 1, 2, 3, true).answer).not.toBe('wrong')
  })
  it('never contradicts the comparison with the original', () => {
    const falls = [flat, first, averageMelody(2, 3)!]
    for (const [a, o] of falls.entries()) for (const said of falls) {
      const v = judgeInSentence(said, o, a).verdict
      expect(v === 'wrong' && said === o).toBe(false)
      expect(v === 'right' && said !== o).toBe(false)
    }
  })
  it('counts the first clear one', () => {
    expect(settle([])).toBeNull()
    expect(settle([{ answer: 'unsure' }, { answer: 'wrong', heard: 0 }, { answer: 'right' }])).toEqual({ answer: 'wrong', heard: 0, later: true })
    expect(settle([{ answer: 'right' }, { answer: 'wrong', heard: 1 }])).toEqual({ answer: 'right' })
    expect(settle([{ answer: 'unsure' }])).toEqual({ answer: 'unsure' })
  })
  it('only says that the accent held when everything was clear', () => {
    const of = (s: string) => [...s].map((c, i) => ({ where: i === 0 ? 'alone' as const : i === 1 ? 'particle' as const : 'sentence' as const, answer: ({ r: 'right', w: 'wrong', u: 'unsure', n: 'none' } as const)[c as 'r'] }))
    expect(['rrrr', 'rrur', 'rrnn', 'rr', 'rwrr', 'wwu', 'ruu', 'uuuu'].map((s) => heldUp(of(s)).held)).toEqual(['held', 'clear', 'clear', 'clear', 'mixed', 'never', 'few', 'few'])
    expect(heldText(of('rrur'))).toContain('still open')
  })
})

describe('a word in a sentence that was said', () => {
  it('is found in the sound, and another sentence is noticed', async () => {
    const x = wav('tests/fixtures/ame_ref.wav').samples, track = await trackOf(x, FMAX_SPEECH), text = await line(AME), place = placeAt(text, 0)!
    const said = measureInLine(x, track, text, place.mora, place.kana.length)!
    expect(said.fits).toBe(true)
    expect(said.heights.length).toBe(12)
    // It falls after あ, and as always the voice is a little late.
    expect(said.heights[5]).toBeGreaterThan(said.heights[11] + 3)
    const higher = wav('tests/fixtures/ame_higher_voice.wav').samples
    const mine = measureInLine(higher, await trackOf(higher, FMAX_SPEECH), text, place.mora, place.kana.length)!
    expect(answerFor('sentence', mine.heights, said.heights, place.drop, place.own, place.kana.length).answer).not.toBe('wrong')
    expect(measureInLine(x, track, await line(KYO), 0, 2)?.fits).toBe(false)
  })
})

describe('the file of tries', () => {
  it('survives a restart, damaged lines and nonsense', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yokuyo-tries-'))
    const file = join(dir, 'word-tries.jsonl')
    const a = new WordTries(file)
    await a.load()
    await a.save({ word: '橋', kana: 'はし', accent: 2, results: [{ where: 'alone', answer: 'right' }, { where: 'sentence', answer: 'wrong', heard: 0, later: true, text: '橋を渡る。' }] })
    await expect(a.save({ word: '橋', kana: 'はし', accent: 2, results: [] })).rejects.toThrow()
    await writeFile(file, `${await readFile(file, 'utf8')}{broken\nnull\n{"word":"x"}\n`)
    const b = new WordTries(file)
    await b.load()
    expect(b.list()).toEqual(a.list())
    expect(b.list()[0].results[1]).toEqual({ where: 'sentence', answer: 'wrong', heard: 0, later: true, text: '橋を渡る。' })
    await rm(dir, { recursive: true })
  })
})
