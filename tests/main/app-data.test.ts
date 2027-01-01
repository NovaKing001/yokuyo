import { flushWrites } from '../../src/main/store'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guessFieldMap, isWordField } from '../../src/main/anki-fields'
import { boldIn } from '../../src/main/anki'
import { Jobs, type JobContext, type JobOutcome, type JobSpec } from '../../src/main/jobs'
import { mergeSettings } from '../../src/main/settings'
import { Takes } from '../../src/main/takes'
import { Looped } from '../../src/main/looped'
import { Review } from '../../src/main/review'
import { DEFAULT_SETTINGS } from '@shared/defaults'

const used = (map: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(map).filter(([, v]) => v !== 'none'))

describe('Anki fields', () => {
  it('knows Kiku and Lapis', () => {
    const fields = ['Expression', 'ExpressionFurigana', 'ExpressionReading', 'ExpressionAudio', 'SelectionText', 'MainDefinition', 'DefinitionPicture', 'Sentence', 'SentenceFurigana', 'SentenceAudio', 'Picture', 'Glossary', 'Hint', 'IsSentenceCard', 'PitchPosition', 'Frequency', 'MiscInfo']
    const map = guessFieldMap(fields)
    expect(Object.keys(map)).toEqual(fields)
    expect(used(map)).toEqual({ Sentence: 'sentence', SentenceFurigana: 'sentenceFurigana', SentenceAudio: 'sentenceAudio', Picture: 'picture', MiscInfo: 'source' })
  })
  it('manages other note types', () => {
    expect(used(guessFieldMap(['Word', 'Reading', 'Meaning', 'Sentence', 'Sentence Audio', 'Sentence Meaning', 'Image', 'Audio', 'Source']))).toEqual({ Sentence: 'sentence', 'Sentence Audio': 'sentenceAudio', 'Sentence Meaning': 'translation', Image: 'picture', Source: 'source' })
    expect(used(guessFieldMap(['Front', 'Back']))).toEqual({ Front: 'sentence', Back: 'sentenceAudio' })
    expect(used(guessFieldMap(['単語', '例文', '例文音声', '画像']))).toEqual({ 例文: 'sentence', 例文音声: 'sentenceAudio', 画像: 'picture' })
  })
  it('protects the word itself', () => {
    for (const f of ['Expression', 'ExpressionReading', 'Expression Audio', 'Word', '単語', 'MainDefinition']) expect(isWordField(f), f).toBe(true)
    for (const f of ['Sentence', 'SentenceAudio', 'Picture', 'MiscInfo']) expect(isWordField(f), f).toBe(false)
  })
  it('keeps the bold word', () => {
    expect(boldIn('いい<b>天気</b>だ', '今日は天気がいい')).toEqual([3, 5])
    expect(boldIn('いい<b> 天気[てんき]</b>だ', '今日は天気がいい')).toEqual([3, 5])
    expect(boldIn('<b>雨</b>', 'a < b')).toBeUndefined()
  })
})

describe('settings', () => {
  it('fills gaps, ignores wrong types, clears optional values', () => {
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS)
    const s = mergeSettings({ latencyMs: 'x', strictness: 0.9, micDeviceId: 'm', extra: 1, anki: { deck: '日本語', tags: 'no', fields: { A: 'f' } } })
    expect(s).toMatchObject({ latencyMs: 0, strictness: 0.9, micDeviceId: 'm', anki: { deck: '日本語', tags: ['yokuyo'], url: DEFAULT_SETTINGS.anki.url } })
    expect(s).not.toHaveProperty('extra')
    expect(mergeSettings(s, { micDeviceId: undefined, anki: { fields: { B: '{screenshot}' } } }).anki).toMatchObject({ deck: '日本語', fields: { B: '{screenshot}' } })
    expect(mergeSettings(s, { micDeviceId: undefined })).not.toHaveProperty('micDeviceId')
    expect(DEFAULT_SETTINGS.anki.fields).toEqual({})
  })
  it('gives settings saved before the countdown existed a 3 second one', () => {
    expect(mergeSettings({ repeatOriginal: 2 })).toMatchObject({ repeatOriginal: 2, countdown: true, countdownSec: 3 })
    expect(mergeSettings({ countdown: false, countdownSec: 5 })).toMatchObject({ countdown: false, countdownSec: 5 })
  })
})

describe('volume', () => {
  it('stays between silence and full', () => {
    expect(mergeSettings({ volume: 3, guideVolume: -1, muted: true })).toMatchObject({ volume: 1, guideVolume: 0, muted: true })
    expect(mergeSettings({ volume: 0.4, muted: 'yes' })).toMatchObject({ volume: 0.4, muted: false })
    expect(mergeSettings({ latencyMs: 80 })).toMatchObject({ volume: 1, muted: false })
  })
})

describe('the review log', () => {
  it('survives a restart, damaged lines and nonsense', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yokuyo-review-'))
    const file = join(dir, 'review.jsonl')
    const a = new Review(file)
    await a.load()
    await a.save({ card: '駅|えき', score: 140 })
    await a.save({ card: 'どこ|どこ', drop: true })
    await expect(a.save({ card: '', score: 3 })).rejects.toThrow()
    await expect(a.save({ card: 'x', score: NaN })).rejects.toThrow()
    await writeFile(file, `${await readFile(file, 'utf8')}{broken\nnull\n{"card":"x"}\n`)
    const b = new Review(file)
    await b.load()
    expect(b.log().map(({ card, score, drop }) => ({ card, score, drop }))).toEqual([{ card: '駅|えき', score: 100, drop: undefined }, { card: 'どこ|どこ', score: undefined, drop: true }])
    await rm(dir, { recursive: true })
  })
})

describe('the log of looped lines', () => {
  it('survives a restart, damaged lines and nonsense', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yokuyo-looped-'))
    const file = join(dir, 'looped.jsonl')
    const a = new Looped(file)
    await a.load()
    const spot = { mediaId: 'm', cueId: 'c', cueText: '雨が降る', cueStart: 1, cueEnd: 2 }
    const how = { text: '雨が降る', start: 1, end: 2, rate: 1, strictness: 0.5, song: false }
    await a.save({ line: 'a', looped: { ...spot, part: { range: { from: 0, to: 1 }, text: '雨が' } } })
    await a.save({ line: 'a', graph: { ...how, score: 90 } })
    await a.save({ line: 'a', cold: { ...how, score: 140 } })
    await a.save({ line: 'a', drop: true })
    await expect(a.save({ line: 'a' })).rejects.toThrow()
    await expect(a.save({ line: 'a', cold: { ...how, score: NaN } })).rejects.toThrow()
    await expect(a.save({ line: 'a', looped: { ...spot, cueText: ' ' } })).rejects.toThrow()
    await expect(a.save({ line: 'a', looped: { ...spot, part: { range: { from: 2, to: 1 }, text: 'x' } } })).rejects.toThrow()
    await writeFile(file, `${await readFile(file, 'utf8')}{broken\nnull\n{"line":"x","at":1}\n{"line":"x","looped":{},"at":1}\n`)
    const b = new Looped(file)
    await b.load()
    expect(b.log()).toEqual(a.log())
    expect(b.log().map((e) => e.cold?.score ?? e.graph?.score)).toEqual([undefined, 90, 100, undefined])
    await rm(dir, { recursive: true })
  })
})

describe('takes', () => {
  let dir: string
  beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'yokuyo-takes-'))))
  afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const meta = { mediaId: 'm', cueId: 'c', cueText: '雨', cueStart: 1, cueEnd: 2, mode: 'shadow' as const, total: 60, grade: 'C' as const, parts: { melody: 1, rhythm: 1, sound: 1 }, morae: [] }

  it('keeps which words were practiced, and leaves them out of the best score', async () => {
    const takes = new Takes(dir, () => undefined)
    await takes.save({ ...meta, rate: 0.75, offset: 0.4 }, null)
    await takes.save({ ...meta, total: 95, part: { from: 1, to: 2 }, rate: 1, offset: -0.1 }, null)
    const again = new Takes(dir, () => undefined)
    await again.load()
    expect(again.list().find((t) => t.part)).toMatchObject({ part: { from: 1, to: 2 }, rate: 1, offset: -0.1, total: 95 })
    expect(again.list().find((t) => !t.part)).toMatchObject({ rate: 0.75, offset: 0.4 })
    expect(again.stats('m')).toEqual({ takeCount: 2, bestScore: 60 })
  })
  it('drops malformed details and still reads takes from before', async () => {
    const takes = new Takes(dir, () => undefined)
    const saved = await takes.save({ ...meta, part: { from: 3, to: 1 }, rate: 0, offset: NaN }, null)
    expect((await takes.save({ ...meta, alone: { strictness: 0.4, song: true } }, null)).alone).toEqual({ strictness: 0.4, song: true })
    expect(await takes.save({ ...meta, alone: { strictness: 'x' } as never }, null)).not.toHaveProperty('alone')
    for (const k of ['part', 'rate', 'offset']) expect(saved).not.toHaveProperty(k)
    const old = { ...meta, id: '00000000-0000-4000-8000-000000000000', createdAt: 5 }
    await writeFile(join(dir, 'takes.jsonl'), `${JSON.stringify(old)}\n{broken\n${JSON.stringify({ ...old, id: old.id.replace(/0$/, '1'), part: 'x', rate: '1' })}\n`)
    await takes.load()
    expect(takes.list()).toEqual([old, { ...old, id: old.id.replace(/0$/, '1') }])
  })
})

describe('jobs', () => {
  let dir: string
  beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'yokuyo-jobs-'))))
  afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const spec = (path: string): JobSpec => ({ type: 'import', path })
  const until = async (ok: () => boolean): Promise<void> => {
    while (!ok()) await new Promise((r) => setTimeout(r, 5))
  }

  it('runs two at a time, cancels, retries and dismisses', async () => {
    let active = 0
    let most = 0
    const open = new Map<string, () => void>()
    const work = (s: JobSpec, ctx: JobContext): Promise<JobOutcome> => {
      most = Math.max(most, ++active)
      const name = (s as { path: string }).path
      return new Promise<JobOutcome>((resolve, reject) => {
        open.set(name, () => resolve({ mediaId: name, notes: name === 'a' ? ['note'] : undefined }))
        ctx.signal.addEventListener('abort', () => reject(new Error('stopped')))
      }).finally(() => active--)
    }
    const jobs = new Jobs(join(dir, 'jobs.json'), work, () => undefined)
    const [a, b, c] = ['a', 'b', 'c'].map((n) => jobs.add(spec(n), n))
    expect(jobs.add(spec('a'), 'a').id).toBe(a.id)
    const stage = (id: string) => jobs.list().find((j) => j.id === id)?.stage
    expect([stage(a.id), stage(b.id), stage(c.id)]).toEqual(['preparing', 'preparing', 'queued'])
    await jobs.cancel(b.id)
    expect(stage(b.id)).toBe('cancelled')
    await until(() => open.has('c'))
    open.get('a')!()
    await until(() => stage(a.id) === 'done')
    expect(jobs.list()[0]).toMatchObject({ mediaId: 'a', errorDetail: 'note' })
    open.delete('b')
    expect(jobs.retry(b.id).id).toBe(b.id)
    await until(() => open.has('b'))
    await jobs.dismiss(b.id)
    await jobs.dismiss(a.id)
    expect(jobs.list().map((j) => j.id)).toEqual([c.id])
    expect(most).toBe(2)
    await jobs.close()
  })

  it('lets Whisper take one recording at a time, without holding up downloads', async () => {
    const jobs = new Jobs(join(dir, 'jobs.json'), (_s, ctx) => new Promise((_r, no) => ctx.signal.addEventListener('abort', () => no(new Error('x')))), () => undefined)
    for (const mediaId of ['a', 'b']) jobs.add({ type: 'transcribe', mediaId, want: 'subtitles', early: true }, mediaId)
    for (const n of ['c', 'd', 'e']) jobs.add(spec(n), n)
    expect(jobs.list().map((j) => j.stage)).toEqual(['listening', 'queued', 'preparing', 'preparing', 'queued'])
    expect([jobs.busyWith('b'), jobs.busyWith('c')]).toEqual([true, false])
    await jobs.cancel(jobs.list()[0].id)
    await until(() => jobs.list()[1].stage === 'listening')
    expect(jobs.busyWith('a')).toBe(false)
    await jobs.close()
    await flushWrites()
  })

  it('offers a retry for what was cut off', async () => {
    const file = join(dir, 'jobs.json')
    const jobs = new Jobs(file, (_s, ctx) => new Promise((_r, no) => ctx.signal.addEventListener('abort', () => no(new Error('x')))), () => undefined)
    const j = jobs.add(spec('a'), 'a')
    await jobs.close()
    const again = new Jobs(file, async () => ({ mediaId: 'm' }), () => undefined)
    await again.load()
    expect(again.list()).toMatchObject([{ id: j.id, stage: 'error', error: expect.stringMatching(/Interrupted/) }])
    again.retry(j.id)
    await until(() => again.list()[0].stage === 'done')
    await again.close()
    await writeFile(file, '{broken')
    const third = new Jobs(file, async () => ({ mediaId: 'm' }), () => undefined)
    await third.load()
    expect(third.list()).toEqual([])
    expect(await readFile(`${file}.corrupt`, 'utf8')).toBe('{broken')
  })
})
