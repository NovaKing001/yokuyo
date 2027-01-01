import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Anki, readable } from '../../src/main/anki'
import { ankiConnect } from '../../src/main/anki-connect'
import { Known, readAsb, wordField, wordsIn } from '../../src/main/known'
import { DEFAULT_SETTINGS } from '../../src/shared/defaults'
import type { Frequency } from '@shared/anki'
import type { AnkiBookRequest, AnkiMediaRequest, KnownLevel, OwnFound, VoiceWord } from '../../src/shared/types'

/** As much of AnkiConnect as is needed; its answers were taken from the real one. */
interface Note { noteId: number; mod: number; modelName: string; tags: string[]; fields: Record<string, string> }
let notes: Note[] = []
let files: string[] = []
let calls: string[] = []
/** adds the note, but the answer never comes */
let silent = false
let server: Server
let port = 0
let FIELDS = ['Expression', 'Sentence', 'SentenceAudio', 'Picture']
const act = (action: string, p: any): unknown => {
  if (action === 'version') return 6
  if (action === 'deckNames') return ['Mining']
  if (action === 'modelNames') return ['Kiku']
  if (action === 'modelFieldNames') return FIELDS
  if (action === 'findNotes') {
    const q = p.query as string
    if (q.includes('-"tag:')) return notes.map((n) => n.noteId)
    const file = /yokuyo\\_([^*]+)\*/.exec(q)?.[1].replace(/\\/g, '')
    const first = [...q.matchAll(/"Expression:([^"_]*)"/g)].map((m) => m[1])
    return notes.filter((n) => (file ? n.fields.SentenceAudio.includes(file) : first.length ? first.includes(n.fields.Expression) : true)).map((n) => n.noteId)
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

const DICT = (id: string, title: string, more = {}) => ({ id, title, enabled: true, entries: 1, pitches: 0, bytes: 0, ...more })
let dictionaries: ReturnType<typeof DICT>[] = []
let found: OwnFound[] = []
let common: Frequency[] = []
beforeEach(() => { dictionaries = []; found = []; common = [] })
const maker = (over = {}, dir = mkdtempSync(join(tmpdir(), 'yokuyo-anki-')), say?: (text: string) => Promise<Buffer | null>, picture?: (word: string, kana: string) => string | undefined, sayWord?: (w: Omit<VoiceWord, 'accent'> & { accent?: number }) => Promise<Buffer | null>, more = {}) => {
  const cfg = { ...DEFAULT_SETTINGS.anki, enabled: true, url: `http://127.0.0.1:${port}`, deck: 'Mining', noteType: 'Kiku', fields: { Expression: '{expression}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceAudio: '{sentence-audio}', Picture: '{screenshot}' }, ...over }
  const library = { get: () => ({ title: 'Film' }), playable: () => ({ path: '/film.mp4', kind: 'video' }), shotOf: async () => null }
  const ffmpeg = { exec: async (args: string[]) => { await writeFile(args.at(-1)!, 'x') } }
  const said: { sent: number; waiting: unknown[] }[] = []
  const anki = new Anki(() => cfg as never, library as never, ffmpeg as never, dir, { dictionaries: { list: () => dictionaries, lookup: () => found, frequencies: () => common } as never, remote: async () => '', say, picture, sayWord, dir: join(dir, 'waiting'), changed: (e) => said.push(e), ...more })
  return { anki, cfg, dir, said }
}
const line = (word: string, over: Partial<AnkiMediaRequest> = {}): AnkiMediaRequest => ({ mode: 'new', mediaId: 'm', start: 1, end: 2, sentence: `${word}だ`, word: { word, kana: word, furigana: word, accents: [], patterns: [], meaning: '', spellings: [word], at: [0, word.length] }, ...over })
const sentence = (word: string, over: Partial<AnkiBookRequest> = {}): AnkiBookRequest => ({ ...line(word), mediaId: undefined, start: undefined, end: undefined, book: { title: 'こころ', chapter: '上' }, ...over } as AnkiBookRequest)

describe('whether a word has a card', () => {
  it('is asked of Anki each time, and nothing is said while it is closed', async () => {
    const { anki, cfg } = maker()
    expect(await anki.find(['雨'])).toBeNull()
    await anki.send(line('雨'))
    expect([await anki.find(['雨']), await anki.find(['傘']), await anki.find([])]).toEqual([notes[0].noteId, null, null])
    notes = []
    expect(await anki.find(['雨'])).toBeNull()
    cfg.url = 'http://127.0.0.1:1'
    expect(await anki.find(['雨'])).toBeNull()
    expect(await anki.findAll(['雨'])).toBeNull()
  })
  it('can be asked for many words at once', async () => {
    const { anki } = maker()
    for (const w of ['雨', '傘', '橋']) await anki.send(line(w))
    calls = []
    const many = Array.from({ length: 120 }, (_, i) => `語${i}`)
    expect(await anki.findAll([...many.slice(0, 60), '傘', ...many.slice(60), '雨', '雨だ'])).toEqual(['傘', '雨'])
    expect(calls.filter((c) => c === 'findNotes')).toHaveLength(3)
  })
})
describe('how common a word is', () => {
  const map = { fields: { Expression: '{expression}', Picture: '{frequencies}', Sentence: '{frequency-harmonic-rank}' } }
  it('goes on the card as a list and as one number', async () => {
    dictionaries = [DICT('1', 'A & B', { entries: 0, frequencies: 9 })]
    common = [{ title: 'A & B', shown: '100㋕', value: 100 }, { title: 'C', shown: '300', value: 300 }]
    await maker(map).anki.send(line('雨'))
    expect(notes[0].fields).toMatchObject({ Picture: '<ul style="text-align: left;"><li>A &amp; B: 100㋕</li><li>C: 300</li></ul>', Sentence: '150' })
  })
  it('puts a word that no dictionary has at the end, and says nothing without a dictionary', async () => {
    dictionaries = [DICT('1', 'A', { entries: 0, frequencies: 9 })]
    await maker(map).anki.send(line('雨'))
    expect(notes[0].fields).toMatchObject({ Picture: '', Sentence: '9999999' })
    dictionaries = [DICT('1', 'A')]
    await maker(map).anki.send(line('雪'))
    expect(notes[1].fields).toMatchObject({ Picture: '', Sentence: '' })
  })
})
describe('cards from books', () => {
  const map = { fields: { Expression: '{expression}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceAudio: '{sentence-audio}', Picture: '{source}' } }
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
    const { anki } = maker({ fields: { Expression: '{expression}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceAudio: '{sentence-audio}', Picture: '{word-picture}' } }, dir, undefined, (w) => (w === '雨' ? file : undefined))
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
    dictionaries = [DICT('english', 'JMdict', { builtIn: true })]
    const { anki } = maker({ fields: { Expression: '{expression}', Sentence: '{main-definition}', SentenceAudio: '{sentence-audio}', Picture: '{screenshot}' } }, dir, undefined, () => file)
    await anki.send(line('雨', { word: { ...line('雨').word!, meaning: 'rain' } }))
    expect(notes[0].fields.Sentence).toMatch(/<img src="yokuyo_m_1000_.*_word\.jpg" style="max-height: 240px">/)
    files = []
    await anki.send(line('雨', { mode: 'update', noteId: notes[0].noteId }))
    expect(files.some((f) => f.includes('_word'))).toBe(false)
  })
})

describe('fields that hold any text', () => {
  const was = FIELDS
  afterEach(() => { FIELDS = was })
  const KIKU = ['Expression', 'MainDefinition', 'Sentence', 'SentenceFurigana', 'Glossary', 'IsWordAndSentenceCard', 'IsSentenceCard', 'PitchPosition', 'SentenceAudio']
  const fields = { Expression: '{expression}', MainDefinition: '{main-definition}', Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceFurigana: '{sentence-furigana-bold}', Glossary: '{glossary}', IsWordAndSentenceCard: 'f', PitchPosition: '{pitch-accent-positions}', SentenceAudio: '{sentence-audio}' }
  const entry = (...defs: OwnFound['entries'][number]['defs']) => ({ term: '化粧水', reading: 'けしょうすい', tags: [], defs })
  const water = (over = {}) => line('化粧水', { sentence: '化粧水ってどれだけ', sentenceFurigana: '化粧水[けしょうすい]ってどれだけ', word: { ...line('化粧水').word!, accents: [2, 0], ...over } })
  beforeEach(() => {
    FIELDS = KIKU
    dictionaries = [DICT('a', '新辞林'), DICT('b', '旺文社国語辞典 第十一版')]
    found = [{ id: 'a', title: '新辞林', accents: [], entries: [entry(['化粧下に使う液。'])] }, { id: 'b', title: '旺文社国語辞典 第十一版', accents: [], entries: [entry(['【化粧水】\n', { tag: 'span', content: ['肌を整える', { tag: 'ruby', content: ['液', { tag: 'rt', content: ['えき'] }] }] }, '。'])] }]
  })
  it('make a card like one from Yomitan, with what was highlighted in bold in both places', async () => {
    const { anki } = maker({ fields })
    // 肌を整える液えき, from after the headword and its line break
    await anki.send(water({ picked: { text: '肌を整える液', at: [{ dict: 'b', entry: 0, def: 0, from: 6, to: 14 }] } }))
    const item = '<li data-dictionary="旺文社国語辞典 第十一版"><i>(旺文社国語辞典 第十一版)</i> 【化粧水】<br><span><b>肌を整える</b><ruby><b>液</b><rt><b>えき</b></rt></ruby></span>。</li>'
    expect(notes[0].fields).toMatchObject({
      Expression: '化粧水', Sentence: '<b>化粧水</b>ってどれだけ', SentenceFurigana: '<b>化粧水[けしょうすい]</b>ってどれだけ', IsWordAndSentenceCard: 'f', IsSentenceCard: '', PitchPosition: '2,0',
      MainDefinition: `<div style="text-align: left;" class="yomitan-glossary"><ol>${item}</ol></div>`,
      Glossary: `<div style="text-align: left;" class="yomitan-glossary"><ol><li data-dictionary="新辞林"><i>(新辞林)</i> 化粧下に使う液。</li>${item}</ol></div>`,
    })
  })
  it('take the first dictionary, or the one that is asked for', async () => {
    const { anki, cfg } = maker({ fields, duplicates: 'allow' })
    await anki.send(water())
    expect(notes[0].fields.MainDefinition).toContain('新辞林')
    expect(notes[0].fields.Glossary).not.toContain('<b>')
    Object.assign(cfg.fields, { MainDefinition: '<p>{single-glossary-旺文社国語辞典-第十一版-no-dictionary}</p>' })
    await anki.send(water())
    expect(notes[1].fields.MainDefinition).toMatch(/^<p>.*第十一版">【化粧水】.*<\/p>$/)
    cfg.boldPicked = false
    Object.assign(cfg.fields, { MainDefinition: '{main-definition}' })
    await anki.send(water({ picked: { text: '肌', at: [{ dict: 'b', entry: 0, def: 0, from: 6, to: 7 }] } }))
    expect(notes[2].fields.MainDefinition).toContain('新辞林')
  })
  it('leave marks for words off a card for a line, and marks alone when a card is updated', async () => {
    const { anki } = maker({ fields })
    await anki.send({ ...water(), word: undefined })
    expect(notes[0].fields).toMatchObject({ Expression: '化粧水ってどれだけ', Sentence: '化粧水ってどれだけ', IsWordAndSentenceCard: '', IsSentenceCard: 'x', Glossary: '' })
    Object.assign(notes[0].fields, { IsWordAndSentenceCard: 'mine', Glossary: 'mine', Sentence: '<b>液</b>' })
    await anki.send({ ...water(), sentence: 'この液は', sentenceFurigana: 'この 液[えき]は', word: undefined, mode: 'update', noteId: notes[0].noteId })
    expect(notes[0].fields).toMatchObject({ IsWordAndSentenceCard: 'mine', Glossary: 'mine', Sentence: 'この<b>液</b>は' })
  })
  it('are suggested by their names, and by what the newest cards have in common', async () => {
    const { anki } = maker()
    notes = Array.from({ length: 8 }, (_, i) => ({ noteId: i + 1, mod: 1, modelName: 'Kiku', tags: [], fields: { ...Object.fromEntries(KIKU.map((f) => [f, `${f}${i}`])), IsWordAndSentenceCard: 'f', IsSentenceCard: '' } }))
    expect(await anki.suggestFields('Kiku')).toEqual(fields)
  })
  it('still make the cards that have waited since an older version', async () => {
    const away = maker({ url: 'http://127.0.0.1:9', fields })
    await away.anki.send(water())
    away.anki.close()
    const file = join(away.dir, 'waiting', 'waiting.json')
    const [draft] = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, JSON.stringify([{ ...draft, text: { none: '', sentence: 'x', source: 'Film (0:01)', word: '化粧水' } }]))
    const { anki } = maker({ fields }, away.dir)
    await anki.load()
    await anki.sendWaiting()
    expect(notes[0].fields).toMatchObject({ Expression: '化粧水', Sentence: '<b>化粧水</b>ってどれだけ' })
    expect(notes[0].fields.Glossary).toContain('新辞林')
    anki.close()
  })
  it('get the word from the synthetic voice only when they ask for it', async () => {
    const said: string[] = []
    const { anki, cfg } = maker({ fields, duplicates: 'allow' }, undefined, undefined, undefined, async (w) => { said.push(w.word); return Buffer.from('wav') })
    await anki.send(water())
    expect(said).toEqual([])
    Object.assign(cfg.fields, { IsWordAndSentenceCard: '{audio}' })
    const r = await anki.send(water())
    expect(notes[1].fields.IsWordAndSentenceCard).toMatch(/^\[sound:yokuyo_.*_said\.mp3\]$/)
    const before = files.length
    await anki.undo(r.undo!)
    expect(before - files.length).toBe(2)
  })
})

describe('what is chosen for many cards at once', () => {
  const words = (known: Known, t: { level: KnownLevel; words: string[]; rise?: string }) => known.follow(t)
  /** with statuses of its own, kept in a folder */
  const both = (over = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'yokuyo-then-'))
    const known: Known = new Known({ dir, call: ankiConnect(() => one.cfg as never), settings: () => ({ on: false, anki: true, deck: '', fields: {} }), changed: () => {} })
    const one = maker(over, undefined, undefined, undefined, undefined, { then: (t: never) => words(known, t), back: (t: never, b: never) => known.takeBack(t, b) })
    return { ...one, known, dir, home: one.dir }
  }
  const then = { level: 2 as const, words: ['雨'], rise: '雨' }
  it('gives a word its status once its card is there, and Undo gives the old one back', async () => {
    const { anki, known } = both()
    await known.mark('雨', 1)
    const a = await anki.send(line('雨', { then }))
    const b = await anki.send(line('傘', { then: { level: 3, words: ['傘', 'かさ'] } }))
    expect(known.words().own).toEqual({ 雨: 2, 傘: 3, かさ: 3 })
    await known.mark('かさ', 5)
    await anki.undo(a.undo!)
    await anki.undo(b.undo!)
    // What was marked by hand in the meantime stays.
    expect(known.words().own).toEqual({ 雨: 1, かさ: 5 })
  })
  it('waits with the status as long as the card does, and leaves it when the word has a card already', async () => {
    const one = both({ url: 'http://127.0.0.1:9' })
    expect((await one.anki.send(line('雨', { then }))).status).toBe('waiting')
    expect(one.known.words().own).toEqual({})
    one.cfg.url = `http://127.0.0.1:${port}`
    await one.anki.sendWaiting()
    expect(one.known.words().own).toEqual({ 雨: 2 })
    await one.known.mark('雨', 4)
    expect((await one.anki.send(line('雨', { then }))).status).toBe('duplicate')
    expect(one.known.words().own).toEqual({ 雨: 4 })
    one.anki.close()
  })
  it('lets the status rise with the card, but never fall, also after a restart', async () => {
    const { known, dir } = both()
    const cache = (level: number) => writeFile(join(dir, 'anki.json'), JSON.stringify({ at: Date.now(), deck: '', fields: [], notes: {}, words: { 子犬: level, 傘: 4 } }))
    await words(known, { level: 2, words: ['仔犬', '子犬'], rise: '子犬' })
    await words(known, { level: 2, words: ['傘'] })
    const open = async () => { const k = new Known({ dir, call: (async () => null) as never, settings: () => ({ on: false, anki: true, deck: '', fields: {} }), changed: () => {} }); await k.load(); return k }
    await cache(1)
    expect((await open()).words().own).toEqual({ 仔犬: 2, 子犬: 2, 傘: 2 })
    await cache(4)
    const k = await open()
    expect(k.words().own).toEqual({ 仔犬: 4, 子犬: 4, 傘: 2 })
    await k.mark('仔犬', 1) // by hand, so it stays there
    expect((await open()).words().own).toMatchObject({ 仔犬: 1, 子犬: 4 })
  })
  const said = (id: string, title: string, text: string): OwnFound => ({ id, title, accents: [], entries: [{ term: '雨', reading: 'あめ', tags: [], defs: [[text]] }] })
  const two = () => { dictionaries = [DICT('a', '新辞林'), DICT('b', '国語辞典'), DICT('c', '漢字辞典')]; found = [said('a', '新辞林', '空の水'), said('b', '国語辞典', '降る水')] }
  it('takes the definition from one dictionary, from all, or from the next one', async () => {
    two()
    const { anki, cfg } = maker({ duplicates: 'allow', fields: { Expression: '{expression}', Sentence: '{main-definition}', Picture: '{glossary}', SentenceAudio: '{sentence-audio}' } })
    for (const dictionary of ['b', 'all', 'c']) await anki.send(line('雨', { dictionary }))
    const [b, all, c] = notes.map((n) => n.fields.Sentence)
    expect(b).toContain('降る水'); expect(b).not.toContain('空の水')
    expect(all).toContain('降る水'); expect(all).toContain('空の水')
    expect(c).toContain('空の水')
    expect(notes[0].fields.Picture).toContain('空の水') // the field for all of them stays one
    cfg.fields = { Expression: '{expression}', Sentence: '{glossary}' } as never
    await anki.send(line('雨', { dictionary: 'b' }))
    expect(notes[3].fields.Sentence).not.toContain('空の水')
    expect((await anki.about(line('雨').word!)).meanings).toEqual([{ id: 'a', title: '新辞林', text: '空の水' }, { id: 'b', title: '国語辞典', text: '降る水' }])
  })
  it('takes the picture from the video, of the word, both or none', async () => {
    two()
    const file = join(mkdtempSync(join(tmpdir(), 'yokuyo-anki-')), 'own.jpg')
    await writeFile(file, 'jpg')
    const { anki } = maker({ duplicates: 'allow', fields: { Expression: '{expression}', Sentence: '{main-definition}', Picture: '{screenshot}', SentenceAudio: '{sentence-audio}' } }, undefined, undefined, (w) => (w === '雨' ? file : undefined))
    for (const picture of ['both', 'video', 'word', 'none'] as const) await anki.send(line('雨', { picture }))
    await anki.send(line('雪', { picture: 'word' }))
    const has = (i: number) => [/_word\.jpg/.test(notes[i].fields.Sentence), /_word\.jpg/.test(notes[i].fields.Picture) ? 'word' : /\.jpg/.test(notes[i].fields.Picture) ? 'video' : '']
    expect([0, 1, 2, 3, 4].map(has)).toEqual([[true, 'video'], [false, 'video'], [false, 'word'], [false, ''], [false, 'video']])
  })
  it('reads definitions as plain text, without the readings above the words', () => {
    expect(readable('【化粧水】<br><span><b>肌</b><ruby>液<rt>えき</rt></ruby></span>&lt;1&gt;<ul><li>a</li><li>b</li></ul>')).toBe('【化粧水】\n肌液<1>a\nb')
  })
})
