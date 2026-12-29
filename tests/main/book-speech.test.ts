import { mkdtempSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BookSpeech, asWritten, cleanBook } from '../../src/main/book-speech'
import type { Cue, MediaItem, ReviewEntry } from '../../src/shared/types'

const place = { chapter: 0, block: 2, at: 5 }
const item = (id: string, over: Partial<MediaItem> = {}): MediaItem => ({ id, title: id, kind: 'audio', source: { type: 'voice', text: id, style: 1, accents: [], book: { id: 'b', title: 'こころ', place } }, durationSec: 1, mediaUrl: '', analysisUrl: '', subtitles: [], takeCount: 0, addedAt: 0, ...over })
const setUp = (items: MediaItem[], review: Partial<ReviewEntry>[] = []) => {
  const dir = mkdtempSync(join(tmpdir(), 'yokuyo-books-'))
  const said: string[] = []
  let list = items
  const library = {
    list: () => list, remove: async (id: string) => { list = list.filter((i) => i.id !== id) },
    findFromBook: (text: string, style: number, id: string) => list.find((i) => i.source.type === 'voice' && i.source.text === text && i.source.style === style && i.source.book?.id === id),
  }
  const importer = { addSpeech: async (text: string) => { const made = item(text, { addedAt: Date.now() }); list = [made, ...list]; return made } }
  const speech = new BookSpeech({ library: library as never, importer: importer as never, voice: { say: async (t: string) => { said.push(t); return { cues: [] } } } as never, review: () => review as ReviewEntry[], reviewFile: join(dir, 'review.jsonl'), files: [join(dir, 'takes.jsonl')] })
  return { speech, dir, said, ids: () => list.map((i) => i.id).sort() }
}

describe('sentences of books for Practice', () => {
  it('are made once, and said the way the book reads them', async () => {
    const { speech, said, ids } = setUp([])
    const book = { id: 'b', title: 'こころ', place }
    const made = await speech.say('私は', 1, { ...book, spoken: 'わたくしは' })
    expect(await speech.say('私は', 1, book)).toBe(made)
    expect([said, ids()]).toEqual([['わたくしは'], ['私は']])
    const cues = [{ id: '0', start: 0, end: 1, text: 'わたくしは。' }, { id: '1', start: 1, end: 2, text: 'はい。' }] as Cue[]
    expect(asWritten(cues, '私は。はい。', 'わたくしは。はい。').map((c) => c.text)).toEqual(['私は。', 'はい。'])
    expect(() => cleanBook({ ...book, place: { ...place, at: -1 } })).toThrow('practiced')
  })
  it('go once nothing needs them, and never before', async () => {
    const other = item('mine', { source: { type: 'voice', text: 'x', style: 1, accents: [] } })
    const { speech, dir, ids } = setUp(
      [item('idle'), item('said', { takeCount: 1 }), item('taken'), item('saved'), item('dropped'), item('fresh', { lastOpenedAt: 900 }), other, item('strange')],
      [{ card: 'a', add: { mediaId: 'saved' } as never }, { card: 'b', add: { mediaId: 'dropped' } as never }, { card: 'b', drop: true }],
    )
    await writeFile(join(dir, 'takes.jsonl'), '{"mediaId":"taken"}\n')
    await writeFile(join(dir, 'review.jsonl'), '{"mediaId":"saved"}\n{"mediaId":"dropped"}\n{"from":"a later version","of":"strange"}\n')
    await speech.tidy(500)
    expect(ids()).toEqual(['fresh', 'mine', 'said', 'saved', 'strange', 'taken'])
  })
  it('all stay when a file can’t be read', async () => {
    const { speech, dir, ids } = setUp([item('idle')])
    await mkdir(join(dir, 'takes.jsonl'))
    await expect(speech.tidy(500)).rejects.toThrow()
    expect(ids()).toEqual(['idle'])
  })
})
