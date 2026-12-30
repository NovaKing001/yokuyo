import { describe, expect, it } from 'vitest'
import { dictionaryMarker, fieldProblems, oneFrequency, fillTemplate, readMarker } from '../../src/shared/anki'
import { boldFurigana } from '../../src/main/anki'
import { guessFields, sameOnAll, templatesFrom } from '../../src/main/anki-fields'
import { mergeSettings } from '../../src/main/settings'

const own = [{ id: '1', title: '旺文社国語辞典 第十一版' }, { id: '2', title: 'Pixiv [2026-06-22]' }, { id: '3', title: 'JMdict' }]
describe('the text of a field', () => {
  const value = (n: string) => ({ word: '雨', none: '', html: '{word}' })[n]
  it('fills in what it knows and leaves the rest', () => {
    expect(fillTemplate('f', value)).toBe('f')
    expect(fillTemplate('<p class="a">{word}</p>{nobody} .a{color:red}', value)).toBe('<p class="a">雨</p>{nobody} .a{color:red}')
    expect(fillTemplate('{{c1::{word}}}', value)).toBe('{{c1::雨}}')
    expect(fillTemplate('{html}', value)).toBe('{word}')
  })
  it('is empty when nothing could be filled in, and has no empty bold', () => {
    expect(fillTemplate('From: {none}', value)).toBe('')
    expect(fillTemplate('{word}<b>{none}</b><b></b>', value)).toBe('雨<b></b>')
  })
  it('finds a dictionary by its name, also in a newer edition', () => {
    expect(dictionaryMarker(own[0].title)).toBe('single-glossary-旺文社国語辞典-第十一版')
    expect(readMarker(dictionaryMarker(own[0].title), own)).toMatchObject({ id: '1', nameless: false })
    expect(readMarker(dictionaryMarker(own[1].title), own)).toMatchObject({ id: '2' })
    expect(readMarker('single-glossary-pixiv-2026-06-22-brief', own)).toMatchObject({ id: '2', nameless: true })
    expect(readMarker('single-glossary-gone', own)).toEqual({ kind: 'missing', key: 'gone' })
    expect(readMarker('jpmn-primary-definition', own)).toMatchObject({ which: 'main-definition' })
    expect(readMarker('constructor', own)).toBeNull()
  })
  it('says what is odd about it', () => {
    expect(fieldProblems('f', own)).toEqual([])
    expect(fieldProblems('{expression} {glossary-brief}', own)).toEqual([])
    expect(fieldProblems('{frequencies}{x}{single-glossary-gone}', own)).toHaveLength(3)
  })
})
describe('one frequency out of several', () => {
  const f = (title: string, value: number | null, counts?: boolean) => ({ title, value, shown: String(value), counts })
  it('takes the first number of each dictionary', () => {
    expect(oneFrequency([f('a', 100), f('a', 5), f('b', 300)], 'harmonic', false)).toBe(150)
    expect(oneFrequency([f('a', 100), f('b', 300)], 'average', false)).toBe(200)
    expect(oneFrequency([f('a', 49)], 'harmonic', false)).toBe(49)
  })
  it('leaves out levels, counts and what is no number', () => {
    expect(oneFrequency([f('JLPT_Level', 1), f('a', null), f('b', 0), f('c', 80, true), f('d', 700)], 'harmonic', false)).toBe(700)
    expect(oneFrequency([f('c', 80, true)], 'harmonic', false)).toBe(9999999)
    expect(oneFrequency([f('c', 80, true)], 'harmonic', true)).toBe(80)
    expect(oneFrequency([], 'average', true)).toBe(0)
  })
  it('needs a dictionary for it', () => {
    const d = [{ id: '1', title: 'a' }]
    expect(fieldProblems('{frequencies}', d)[0]).toContain('needs a frequency dictionary')
    expect(fieldProblems('{jpmn-frequency-sort}', [{ ...d[0], frequencies: 3 }])).toEqual([])
  })
})
describe('the choices of older versions', () => {
  it('become text, with the word fields that were filled by themselves', () => {
    const { anki } = mergeSettings({ anki: { noteType: 'Kiku', fieldMap: { Expression: 'none', ExpressionReading: 'none', Glossary: 'none', MainDefinition: 'none', Hint: 'none', Sentence: 'sentence', Picture: 'picture' } } })
    expect(anki.fields).toEqual({ Expression: '{expression}', ExpressionReading: '{reading}', Glossary: '{glossary}', MainDefinition: '{main-definition}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', Picture: '{screenshot}' })
    expect(anki).not.toHaveProperty('fieldMap')
    expect(mergeSettings({ anki }).anki).toEqual(anki)
  })
  it('stay as chosen when one of them was for the word', () => {
    expect(templatesFrom({ Expression: 'word', Glossary: 'none', X: 'constructor' })).toEqual({ Expression: '{expression}' })
    expect(templatesFrom({ Expression: 'none' })).toEqual({})
  })
  it('never come before what is typed now', () => {
    expect(mergeSettings({ anki: { fields: { A: 'f', B: 3, C: '' }, fieldMap: { A: 'sentence' } } }).anki.fields).toEqual({ A: 'f' })
  })
})
it('knows the fields of Kiku', () => {
  expect(guessFields(['Expression', 'ExpressionFurigana', 'ExpressionReading', 'ExpressionAudio', 'SelectionText', 'MainDefinition', 'DefinitionPicture', 'Sentence', 'SentenceFurigana', 'SentenceAudio', 'Picture', 'Glossary', 'Hint', 'IsWordAndSentenceCard', 'IsClickCard', 'IsSentenceCard', 'IsAudioCard', 'PitchPosition', 'PitchCategories', 'Frequency', 'FreqSort', 'MiscInfo'])).toEqual({
    Expression: '{expression}', ExpressionFurigana: '{furigana-plain}', ExpressionReading: '{reading}', ExpressionAudio: '{audio}', Frequency: '{frequencies}', FreqSort: '{frequency-harmonic-rank}', MainDefinition: '{main-definition}', DefinitionPicture: '{word-picture}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceFurigana: '{sentence-furigana-bold}',
    SentenceAudio: '{sentence-audio}', Picture: '{screenshot}', Glossary: '{glossary}', PitchPosition: '{pitch-accent-positions}', PitchCategories: '{pitch-accent-categories}', MiscInfo: '{source}',
  })
})
it('takes over marks that nearly all cards have, and no sounds or known fields', () => {
  const notes = Array.from({ length: 10 }, (_, i) => ({ A: { value: i ? 'f' : '' }, B: { value: '[sound:x.mp3]' }, C: { value: 'same' }, D: { value: `${i}` } }))
  expect(sameOnAll(notes, { C: '{expression}' })).toEqual({ A: 'f' })
  expect(sameOnAll(notes.slice(0, 4), {})).toEqual({})
})
describe('the word in bold in a sentence with furigana', () => {
  it('keeps the space that Anki needs inside', () => {
    expect(boldFurigana('今日[きょう]は 雨[あめ]が 降[ふ]る', '今日は雨が降る', [3, 4])).toBe('今日[きょう]は<b> 雨[あめ]</b>が 降[ふ]る')
    expect(boldFurigana('今日[きょう]は 雨[あめ]が 降[ふ]る', '今日は雨が降る', [5, 7])).toBe('今日[きょう]は 雨[あめ]が<b> 降[ふ]る</b>')
    expect(boldFurigana('今日[きょう]は', '今日は', [0, 1])).toBe('<b>今日[きょう]</b>は')
  })
  it('is left out when the two sentences differ', () => {
    expect(boldFurigana('雨[あめ]<', '雨だ', [0, 1])).toBe('雨[あめ]&lt;')
    expect(boldFurigana('雨[あめ]だ', '雨だ', undefined)).toBe('雨[あめ]だ')
  })
})
