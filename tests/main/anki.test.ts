import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Anki } from '../../src/main/anki'
import { ankiConnect } from '../../src/main/anki-connect'
import { Known, readAsb, wordField, wordsIn } from '../../src/main/known'
import { DEFAULT_SETTINGS } from '../../src/shared/defaults'
import type { AnkiBookRequest, AnkiMediaRequest } from '../../src/shared/types'

/** As much of AnkiConnect as is needed; its answers were taken from the real one. */
interface Note { noteId: number; mod: number; modelName: string; tags: string[]; fields: Record<string, string> }
let notes: Note[] = []
let files: string[] = []
let calls: string[] = []
/** adds the note, but the answer never comes */
let silent = false
let server: Server
let port = 0
const FIELDS = ['Expression', 'Sentence', 'SentenceAudio', 'Picture']
const act = (action: string, p: any): unknown => {
  if (action === 'version') return 6
  if (action === 'deckNames') return ['Mining']
  if (action === 'modelNames') return ['Kiku']
  if (action === 'modelFieldNames') return FIELDS
  if (action === 'findNotes') {
    const q = p.query as string
    const file = /yokuyo\\_([^*]+)\*/.exec(q)?.[1].replace(/\\/g, '')
    const first = /"Expression:([^"_]*)"/.exec(q)?.[1]
    return notes.filter((n) => (file ? n.fields.SentenceAudio.includes(file) : first !== undefined ? n.fields.Expression === first : true)).map((n) => n.noteId)
  }
  if (action === 'notesInfo') return p.notes.map((id: number) => { const n = notes.find((x) => x.noteId === id); return n ? { ...n, fields: Object.fromEntries(FIELDS.map((f, order) => [f, { value: n.fields[f], order }])) } : {} })
  if (action === 'notesModTime') return p.notes.map((noteId: number) => ({ noteId, mod: notes.find((n) => n.noteId === noteId)!.mod }))
  if (action === 'addNote') { const noteId = 100 + notes.length; notes.push({ noteId, mod: 1, modelName: p.note.modelName, tags: p.note.tags, fields: p.note.fields }); return noteId }
  if (action === 'updateNoteFields') return void Object.assign(notes.find((n) => n.noteId === p.note.id)!.fields, p.note.fields)
  if (action === 'deleteNotes') return void (notes = notes.filter((n) => !p.notes.includes(n.noteId)))
  if (action === 'storeMediaFile') { files.push(p.filename); return p.filename }
  if (action === 'deleteMediaFile') return void (files = files.filter((f) => f !== p.filename))
  return null
}
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => {
      const { action, params } = JSON.parse(body)
      calls.push(action)
      const result = act(action, params)
      if (silent && action === 'addNote') return void res.destroy()
      res.end(JSON.stringify({ result, error: null }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
afterAll(() => void server.close())
beforeEach(() => { notes = []; files = []; calls = []; silent = false })

const maker = (over = {}, dir = mkdtempSync(join(tmpdir(), 'yokuyo-anki-')), say?: (text: string) => Promise<Buffer | null>, picture?: (word: string, kana: string) => string | undefined) => {
  const cfg = { ...DEFAULT_SETTINGS.anki, enabled: true, url: `http://127.0.0.1:${port}`, deck: 'Mining', noteType: 'Kiku', fieldMap: { Expression: 'word', Sentence: 'sentence', SentenceAudio: 'sentenceAudio', Picture: 'picture' } as const, ...over }
  const library = { get: () => ({ title: 'Film' }), playable: () => ({ path: '/film.mp4', kind: 'video' }), shotOf: async () => null }
  const ffmpeg = { exec: async (args: string[]) => { await writeFile(args.at(-1)!, 'x') } }
  const said: { sent: number; waiting: unknown[] }[] = []
  const anki = new Anki(() => cfg as never, library as never, ffmpeg as never, dir, { dictionaries: { list: () => [], lookup: () => [] } as never, remote: async () => '', say, picture, dir: join(dir, 'waiting'), changed: (e) => said.push(e) })
  return { anki, cfg, dir, said }
}
const line = (word: string, over: Partial<AnkiMediaRequest> = {}): AnkiMediaRequest => ({ mode: 'new', mediaId: 'm', start: 1, end: 2, sentence: `${word}だ`, word: { word, kana: word, furigana: word, accents: [], patterns: [], meaning: '', spellings: [word], at: [0, word.length] }, ...over })
const sentence = (word: string, over: Partial<AnkiBookRequest> = {}): AnkiBookRequest => ({ ...line(word), mediaId: undefined, start: undefined, end: undefined, book: { title: 'こころ', chapter: '上' }, ...over } as AnkiBookRequest)

describe('cards from books', () => {
  const map = { fieldMap: { Expression: 'word', Sentence: 'sentence', SentenceAudio: 'sentenceAudio', Picture: 'source' } }
  it('have the book and chapter as their source, and the synthetic voice as their sound', async () => {
    const said: string[] = []
    const { anki } = maker(map, undefined, async (t) => { said.push(t); return Buffer.from('wav') })
    expect(await anki.send(sentence('雨', { book: { title: 'こころ', chapter: '上', spoken: 'あめだ' } }))).toMatchObject({ status: 'added', title: '雨' })
    expect(notes[0].fields).toMatchObject({ Expression: '雨', Sentence: '<b>雨</b>だ', Picture: 'こころ (上)' })
    expect(notes[0].fields.SentenceAudio).toMatch(/^\[sound:yokuyo_book_.*\.mp3\]$/)
    expect([said, files.length]).toEqual([['あめだ'], 1])
    expect(Object.keys(await anki.preview(sentence('雨'))).length).toBeGreaterThan(0)
  })
  it('are made without sound when there is no voice, and without a picture', async () => {
    for (const say of [undefined, async () => null, async () => { throw new Error('broken') }]) {
      notes = []
      const { anki } = maker({}, undefined, say)
      expect((await anki.send(sentence('雨'))).status).toBe('added')
      expect(notes[0].fields).toMatchObject({ SentenceAudio: '', Picture: '' })
      expect(await anki.preview(sentence('雨'))).toEqual({ audio: undefined, picture: undefined })
    }
    expect(files).toEqual([])
    await expect(maker().anki.send(sentence('雨', { sentence: ' ' }))).rejects.toThrow('no line')
  })
  it('aren’t added twice without files either, when Anki added them but never answered', async () => {
    const { anki } = maker({ duplicates: 'allow' })
    await anki.send(sentence('雨'))
    silent = true
    expect((await anki.send(sentence('雨'))).status).toBe('waiting')
    silent = false
    await anki.sendWaiting()
    expect(notes).toHaveLength(2)
    expect(anki.waiting()).toEqual([])
    anki.close()
  })
})

describe('cards', () => {
  it('adds one, and takes it back with its files', async () => {
    const { anki } = maker()
    const r = await anki.send(line('雨'))
    expect(r).toMatchObject({ status: 'added', title: '雨' })
    expect(notes[0].fields).toMatchObject({ Expression: '雨', Sentence: '<b>雨</b>だ' })
    expect(files).toHaveLength(2)
    await anki.undo(r.undo!)
    expect([notes, files]).toEqual([[], []])
    await expect(anki.undo(r.undo!)).rejects.toThrow('can’t be undone')
  })
  it('finds a word that is there before anything is stored, and does what was chosen', async () => {
    const { anki, cfg } = maker()
    await anki.send(line('雨'))
    calls = []
    expect(await anki.send(line('雨'))).toMatchObject({ status: 'duplicate', noteId: 100 })
    expect(calls).not.toContain('storeMediaFile')
    const r = await anki.send(line('雨', { duplicates: 'update', sentence: '雨が降る' }))
    expect(r.status).toBe('updated')
    expect(notes[0].fields.Sentence).toBe('<b>雨</b>が降る')
    await anki.undo(r.undo!)
    expect(notes[0].fields.Sentence).toBe('<b>雨</b>だ')
    cfg.duplicates = 'allow'
    await anki.send(line('雨'))
    expect(notes).toHaveLength(2)
  })
  it('two quick presses make one card', async () => {
    const { anki } = maker()
    const r = await Promise.all([anki.send(line('雨')), anki.send(line('雨'))])
    expect(r.map((x) => x.status)).toEqual(['added', 'duplicate'])
  })
  it('keeps cards while Anki is away, also over a restart', async () => {
    const away = maker({ url: 'http://127.0.0.1:9' })
    expect(await away.anki.send(line('雨'))).toMatchObject({ status: 'waiting', noteId: 0 })
    away.anki.close()
    const { anki, said } = maker({}, away.dir)
    await anki.load()
    expect(anki.waiting()).toMatchObject([{ title: '雨' }])
    await anki.sendWaiting()
    expect(notes).toHaveLength(1)
    expect(said.at(-1)).toEqual({ sent: 1, waiting: [] })
    anki.close()
  })
  it('says so instead when waiting is off', async () => {
    const { anki } = maker({ url: 'http://127.0.0.1:9', waitForAnki: false })
    await expect(anki.send(line('雨'))).rejects.toThrow(/Anki/)
    expect(anki.waiting()).toEqual([])
  })
  it('doesn’t add a card twice when Anki added it but never answered', async () => {
    const { anki } = maker({ duplicates: 'allow' })
    silent = true
    expect((await anki.send(line('雨'))).status).toBe('waiting')
    silent = false
    await anki.sendWaiting()
    expect(notes).toHaveLength(1)
    expect(anki.waiting()).toEqual([])
    anki.close()
  })
})

describe('known words', () => {
  it('reads what asbplayer exports', () => {
    const r = (token: string, status: number, more = {}) => ({ profile: 'Default', token, status, ...more })
    expect(readAsb([r('降っ', 2, { lemmas: ['降る'] }), r('雨', 5), r('今日', 1, { states: [0] }), r('山', 0), { nonsense: 1 }, r('雨', 3)]))
      .toEqual({ exact: { 降っ: 2, 雨: 5, 今日: -1 }, base: { 降る: 2 } })
    expect(readAsb([])).toBeNull()
    expect(readAsb({ token: '雨' })).toBeNull()
  })
  it('finds the words in a field', () => {
    expect(wordsIn('食[た]べる')).toEqual(['食べる'])
    expect(wordsIn('観る・見る<br>[sound:a.mp3]')).toEqual(['観る', '見る'])
    expect(wordsIn('<b>雨</b>（あめ）')).toEqual(['雨'])
    expect(wordField(['Front', 'VocabKanji'])).toBe('VocabKanji')
  })
  it('remembers marks and imports, and never writes to Anki', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'yokuyo-known-'))
    const { cfg } = maker()
    notes = [{ noteId: 1, mod: 1, modelName: 'Kiku', tags: [], fields: { Expression: '飴', Sentence: '', SentenceAudio: '', Picture: '' } }]
    const open = () => new Known({ dir, call: ankiConnect(() => cfg as never), settings: () => ({ on: false, anki: true, deck: '', fields: {} }), changed: () => {} })
    const known = open()
    await known.load()
    await known.mark('雨', 5)
    await known.mark('山', 2)
    await known.mark('山', null)
    await known.mark('川', 0)
    const file = join(dir, 'words.json')
    await writeFile(file, JSON.stringify([{ token: '川', status: 4 }]))
    expect(await known.importAsb(file)).toEqual({ words: 1, fresh: 1 })
    await writeFile(file, '{"a": 1}')
    await expect(known.importAsb(file)).rejects.toThrow('Export Words')
    await known.refreshAnki()
    const again = open()
    await again.load()
    expect(again.words()).toMatchObject({ own: { 雨: 5, 川: 0 }, asb: { 川: 4 } })
    expect(Object.keys(again.words().anki)).toEqual(['飴'])
    expect(calls.filter((c) => /^(add|update|delete|store|create|remove|set|gui)/.test(c))).toEqual([])
  })
})

describe('the picture of a word', () => {
  const own = () => { const dir = mkdtempSync(join(tmpdir(), 'yokuyo-anki-')); const file = join(dir, 'own.jpg'); return { dir, file } }
  it('goes in the field chosen for it, and Undo takes its file back', async () => {
    const { dir, file } = own()
    await writeFile(file, 'jpg')
    const { anki } = maker({ fieldMap: { Expression: 'word', Sentence: 'sentence', SentenceAudio: 'sentenceAudio', Picture: 'wordPicture' } }, dir, undefined, (w) => (w === '雨' ? file : undefined))
    const r = await anki.send(line('雨'))
    expect(notes[0].fields.Picture).toMatch(/^<img src="yokuyo_m_1000_.*_word\.jpg">$/)
    expect(files).toHaveLength(2)
    await anki.undo(r.undo!)
    expect(files).toEqual([])
    await anki.send(line('雪'))
    expect(notes[0].fields.Picture).toBe('')
  })
  it('goes below the meaning when no field is for it, and stays off cards that are only updated', async () => {
    const { dir, file } = own()
    await writeFile(file, 'jpg')
    const { anki } = maker({ fieldMap: { Expression: 'word', Sentence: 'wordMeaning', SentenceAudio: 'sentenceAudio', Picture: 'picture' } }, dir, undefined, () => file)
    await anki.send(line('雨', { word: { ...line('雨').word!, meaning: 'rain' } }))
    expect(notes[0].fields.Sentence).toMatch(/<img src="yokuyo_m_1000_.*_word\.jpg" style="max-height: 240px">/)
    files = []
    await anki.send(line('雨', { mode: 'update', noteId: notes[0].noteId }))
    expect(files.some((f) => f.includes('_word'))).toBe(false)
  })
})
