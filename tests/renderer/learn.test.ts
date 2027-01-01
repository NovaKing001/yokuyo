import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnkiRequest, AnkiResult, Cue, KnownLevel, LineText } from '../../src/shared/types'
import { analyzeLine } from '../../src/engine/text/analyze'
import { textTools } from '../engine/helpers'

let read: (t: string) => LineText
vi.mock('@/lib/engine', () => ({ engine: { analyzeText: async (t: string) => read(t), opensIn: async (l: LineText[]) => l.map((x) => x.tokens.map(() => [])), haveEntry: async (l: { surface: string }[]) => l.map((w) => w.surface !== '竈門'), wordEntry: async () => null }, useAwake: () => {} }))
const anki = { findAll: vi.fn(async (_: string[]): Promise<string[] | null> => []), send: vi.fn(), undo: vi.fn(async () => {}), waiting: vi.fn(async () => [] as { id: string }[]), dropWaiting: vi.fn(async () => {}) }
vi.stubGlobal('window', { yokuyo: { anki, dictionaries: { known: async () => [] } } })
const { oneSentence, videoSource } = await import('../../src/renderer/src/learn/source')
const { aloneIn } = await import('../../src/renderer/src/learn/alone')
const { LISTED, toLearn } = await import('../../src/renderer/src/learn/list')
const { mineAll, useMining } = await import('../../src/renderer/src/anki/mine')
const { useKnownWords } = await import('../../src/renderer/src/known/marks')
const { useApp } = await import('../../src/renderer/src/store/app')
const { countUpTo } = await import('../../src/renderer/src/books/count')

const cue = (i: number, text: string): Cue => ({ id: `${i}`, start: i, end: i + 0.9, text })
const CUES = ['傘。', '雨が降るから、\n傘を持って行きます。', '橋を渡って傘を買った。', '字が書けない。'].map((t, i) => cue(i, t))
const source = () => videoSource('m', CUES, (c) => (c.id === '1' ? 'Take an umbrella.' : ''))
const levels = (own = {}) => useKnownWords.setState({ words: { own, asb: {}, asbBase: {}, anki: {}, parents: {} } })
beforeAll(async () => { const tools = await textTools(); read = (t) => analyzeLine(t, tools) })
beforeEach(() => {
  vi.clearAllMocks()
  anki.findAll.mockResolvedValue([])
  levels()
  useApp.setState((s) => ({ toasts: [], settings: { ...s.settings, anki: { ...s.settings.anki, enabled: true } } }))
  useMining.setState((s) => ({ waiting: [], changes: s.changes + 1 }))
})

describe('the words to learn of a video', () => {
  it('come most common first, without those with a status or a card', async () => {
    const words = (await source().words(() => true))!
    const forms = async () => (await toLearn(words))!.map((w) => w.form)
    expect((await forms())[0]).toBe('傘')
    levels({ 傘: 5, 橋: 2 })
    expect(await forms()).not.toEqual(expect.arrayContaining(['傘']))
    expect(await forms()).toContain('雨')
    expect(await forms()).not.toContain('橋')
    anki.findAll.mockResolvedValue(['雨'])
    useMining.setState((s) => ({ changes: s.changes + 1 }))
    expect(await forms()).not.toContain('雨')
    useMining.setState({ waiting: [{ id: 'x', title: '買う', sentence: '', at: 0 }] })
    expect(await forms()).not.toContain('買う')
  })
  it('are all there while Anki is closed, which is asked again later', async () => {
    const words = (await source().words(() => true))!
    anki.findAll.mockResolvedValue(null)
    expect((await toLearn(words))!.map((w) => w.form)).toContain('雨')
    anki.findAll.mockResolvedValue(['雨'])
    expect((await toLearn(words))!.map((w) => w.form)).not.toContain('雨')
  })
  it('have sentences of a good length first, and the word in its place across two lines', async () => {
    const s = source()
    const list = (await toLearn((await s.words(() => true))!))!
    const found = await s.examples(list.find((w) => w.form === '傘')!, 8)
    expect(found.map((e) => e.text)).toEqual(['雨が降るから、傘を持って行きます。', '橋を渡って傘を買った。', '傘。'])
    for (const e of found) expect(e.text.slice(...e.at)).toBe('傘')
    expect(await found[0].request({ word: '傘', kana: 'かさ', accents: [], spellings: [], at: found[0].at })).toMatchObject({ mode: 'new', mediaId: 'm', start: 1, end: 1.9, sentence: '雨が降るから、傘を持って行きます。', translation: 'Take an umbrella.' })
  })
  it('find the sentence of a word that stands there in its potential form', async () => {
    const s = source()
    const w = (await toLearn((await s.words(() => true))!))!.find((x) => x.forms.includes('書ける') || x.form === '書く')!
    expect((await s.examples(w, 1))[0].text).toBe('字が書けない。')
  })
  it('can be stopped, and one subtitle is one sentence', async () => {
    expect(await source().words(() => false)).toBeNull()
    const o = oneSentence('あい \n うえ\nお')
    expect([o.read, o.said, o.place(0), o.place(3), o.place(6)]).toEqual(['あい うえ お', 'あいうえお', 0, 2, 4])
  })
})

it('counts a book only up to the place where the reader stopped', async () => {
  const p = (t: string) => ({ type: 'p' as const, runs: [t] })
  vi.stubGlobal('window', { yokuyo: { ...window.yokuyo, books: { chapter: async (_: string, c: number) => ({ blocks: c ? [p('橋を渡る。'), p('傘を買う。')] : [p('雨が降る。')] }) } } })
  const got = await countUpTo('b', { chapter: 1, block: 0, at: 5 }, () => true)
  expect(got!.words.map(([s]) => s)).toEqual(expect.arrayContaining(['雨', '橋']))
  expect(got!.words.map(([s]) => s)).not.toContain('傘')
  expect(await countUpTo('b', { chapter: 1, block: 0, at: 5 }, () => false)).toBeNull()
})

describe('sentences with one word to learn', () => {
  const alone = async (own: Record<string, KnownLevel>, ticked: KnownLevel[], gone: string[] = []) => {
    levels(own)
    const s = source()
    const words = (await toLearn((await s.words(() => true))!, false, LISTED))!
    const of = aloneIn((await s.scan(LISTED, () => true))!, ticked, new Set(gone))
    return Object.fromEntries(await Promise.all(words.filter((w) => ticked.includes(w.level) && of(w).length).map(async (w) => [w.form, (await s.examples(w, 8, of(w))).map((e) => e.text)])))
  }
  it('are those where no other word has a ticked status', async () => {
    expect((await alone({}, [0])).傘).toEqual(['傘。'])
    const own = { 雨: 5, 降る: 5, 持つ: 5, 行く: 5, 渡る: 5, 買う: 5, 橋: 1, 傘: 1 } as const
    // 橋 has its status too in 橋を渡って傘を買った, so that one is for neither.
    expect(await alone(own, [1])).toEqual({ 傘: ['雨が降るから、傘を持って行きます。', '傘。'] })
    // Until 橋 is marked as known.
    expect((await alone(own, [1], ['橋'])).傘).toContain('橋を渡って傘を買った。')
    // Words without a status don't count when only 1 is ticked.
    expect((await alone({ 傘: 1 }, [1])).傘).toHaveLength(3)
  })
  it('can be stopped', async () => { expect(await source().scan(LISTED, () => false)).toBeNull() })
  it('the words can be those of any status', async () => {
    levels({ 傘: 2, 橋: 1 })
    const words = (await source().words(() => true))!
    expect((await toLearn(words, false, [1, 2]))!.map((w) => [w.form, w.level])).toEqual([['傘', 2], ['橋', 1]])
    useApp.setState((s) => ({ settings: { ...s.settings, cardLevels: [1] } }))
    expect((await toLearn(words))!.map((w) => w.form)).toEqual(['橋'])
    useApp.setState((s) => ({ settings: { ...s.settings, cardLevels: [0] } }))
  })
})

describe('many cards at once', () => {
  const req = async (i: number) => ({ mode: 'new', sentence: `${i}`, mediaId: 'm', start: 0, end: 1 }) as AnkiRequest
  const answer = (...r: Partial<AnkiResult>[]) => { for (const x of r) anki.send.mockResolvedValueOnce({ noteId: 1, ...x }) }
  const toast = () => useApp.getState().toasts.at(-1)!
  it('skip what is in Anki, and one Undo takes all of them back', async () => {
    answer({ status: 'added', undo: 'a' }, { status: 'duplicate' }, { status: 'added', undo: 'b' })
    await mineAll(3, req)
    expect(anki.send.mock.calls.every(([r]) => r.duplicates === 'stop')).toBe(true)
    expect(toast()).toMatchObject({ text: 'Added 2 cards to Anki. 1 word is in Anki already.', action: { label: 'Undo' } })
    toast().action!.run()
    await vi.waitFor(() => expect(anki.undo.mock.calls).toEqual([['b'], ['a']]))
  })
  it('say which status the words have now', async () => {
    answer({ status: 'added', undo: 'a' }, { status: 'added', undo: 'b' })
    await mineAll(2, req, undefined, 'Learning')
    expect(toast().text).toBe('Added 2 cards to Anki. The words are now “Learning”.')
  })
  it('keep what was made when they are stopped', async () => {
    answer({ status: 'added', undo: 'a' })
    await mineAll(5, req, (i) => i < 1)
    expect(anki.send).toHaveBeenCalledTimes(1)
    expect(toast().text).toBe('Added 1 card to Anki.')
  })
  it('that wait for Anki can be taken back too, except those that got there', async () => {
    answer({ status: 'waiting', waitingId: 'x' }, { status: 'waiting', waitingId: 'y' })
    await mineAll(2, req)
    expect(toast()).toMatchObject({ text: '2 cards wait until Anki is open.', action: { label: 'Undo' }, also: { label: 'See the list' } })
    anki.waiting.mockResolvedValue([{ id: 'y' }])
    toast().action!.run()
    await vi.waitFor(() => expect(toast().text).toContain('except for 1 card'))
    expect(anki.dropWaiting.mock.calls).toEqual([['y']])
  })
})
