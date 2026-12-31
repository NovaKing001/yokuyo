import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Dictionaries } from '../../src/main/dictionaries'
import { convertFile } from '../../src/main/dictionaries/collection'
import { makeZip } from './zip'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkM9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
type Row = Record<string, unknown>
/** As Dexie writes it, with the tables in the order of their names. Made up for these tests. */
const exported = (tables: Record<string, Row[]>, space?: number): string => {
  const names = ['dictionaries', 'kanji', 'kanjiMeta', 'media', 'tagMeta', 'termMeta', 'terms']
  const inbound = (n: string): boolean => n === 'terms' || n === 'media'
  return JSON.stringify({
    formatName: 'dexie', formatVersion: 1,
    data: {
      databaseName: 'dict', databaseVersion: 6,
      tables: names.map((name) => ({ name, schema: '++,dictionary', rowCount: (tables[name] ?? []).length })),
      data: names.map((n) => ({ tableName: n, inbound: inbound(n), rows: (tables[n] ?? []).map((r, i) => (inbound(n) ? { ...r, id: i + 1 } : [i + 1, r])) })),
    },
  }, null, space)
}
const term = (dictionary: string, expression: string, reading: string, ...glossary: unknown[]): Row => ({ expression, reading, definitionTags: '名', rules: '', score: 1, glossary, sequence: 1, termTags: '', dictionary })
const ALL = {
  dictionaries: [{ title: '国語', revision: '2', version: 3, author: '作者' }, { title: '頻度', revision: '1', frequencyMode: 'occurrence-based' }, { title: '漢字', revision: '1' }],
  kanji: [{ character: '橋', dictionary: '漢字' }],
  media: [{ dictionary: '国語', path: 'gaiji/a.png', mediaType: 'image/png', width: 40, height: 40, content: PNG, $types: { content: 'arraybuffer' } }],
  tagMeta: [{ name: '名', category: '', order: 0, notes: '名詞', score: 0, dictionary: '国語' }],
  termMeta: [{ expression: '橋', mode: 'freq', data: 12, dictionary: '頻度' }, { expression: '橋', mode: 'pitch', data: { reading: 'はし', pitches: [{ position: 2 }] }, dictionary: '国語' }],
  terms: [
    term('国語', '橋', 'はし', '川にかける "橋" \\ [}{', { type: 'structured-content', content: [{ tag: 'img', path: 'gaiji/a.png', width: 40, height: 40 }, { tag: 'img', path: 'b.png', width: 900, height: 900, preferredWidth: 3, sizeUnits: 'em' }, { tag: 'span', data: { class: 'gaiji' }, content: { tag: 'img', path: 'c.svg', width: 9, height: 9 } }] }),
    // Yomitan puts the word where the reading was empty
    term('国語', '箸', '箸', '二本の棒'), term('国語', 'う～ん', 'う～ん', '迷う声'), term('国語', 'きれい', 'きれい', '美しい'),
  ],
}

let dir: string
let own: Dictionaries
const save = async (name: string, text: string): Promise<string> => { const p = join(dir, name); await writeFile(p, text); return p }
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-')); own = new Dictionaries(join(dir, 'own'), (s, to, p) => convertFile(s, to, p), () => {}, () => {}); await own.load() })
afterEach(async () => { own.closeAll(); await rm(dir, { recursive: true, force: true }) })
const clean = async (): Promise<void> => expect((await readdir(join(dir, 'own'))).filter((n) => n.endsWith('.part'))).toEqual([])

describe('a dictionary collection from Yomitan', () => {
  it.each([undefined, 2])('brings all that can be used, each on its own (indent %s)', async (space) => {
    const r = await own.add([await save('yomitan-dictionaries.json', exported(ALL, space))])
    expect(r.failed).toEqual([])
    expect(r.unusable).toEqual(['漢字'])
    expect(own.list().map((d) => [d.title, d.entries, d.pitches, d.frequencies ?? 0])).toEqual([['国語', 4, 1, 0], ['頻度', 0, 0, 1], ['JMdict', 0, 0, 0]])
    expect(own.list()[0]).toMatchObject({ revision: '2', author: '作者', enabled: true })
    const [found] = own.lookup(['橋'], 'はし')
    expect(found.accents).toEqual([2])
    expect(found.entries[0].tags).toEqual([{ name: '名', note: '名詞' }])
    expect(found.entries[0].defs[0]).toEqual(['川にかける "橋" \\ [}{'])
    // sizes as the dictionary gave them, not those of the picture file
    expect(found.entries[0].defs[1]).toMatchObject([{ image: { sign: true } }, { image: { width: 3, em: true } }, { content: [{ image: { sign: true } }] }])
    expect(found.entries[0].defs[1]).not.toMatchObject([{ image: { width: 40 } }])
    expect(own.image(own.list()[0].id, 'gaiji/a.png')?.type).toBe('image/png')
    expect(own.lookup(['箸'], 'はし')[0].entries[0].reading).toBe('')
    expect(own.lookup(['う～ん'], 'う～ん')[0].entries[0].reading).toBe('う～ん')
    expect(own.lookup(['きれい'], 'きれい')[0].entries).toHaveLength(1)
    expect(own.frequencies(['橋'], 'はし')).toMatchObject([{ title: '頻度', value: 12, counts: true }])
    await clean()
  })
  it('leaves what is there alone, unless it has a newer edition', async () => {
    const zip = (revision: string): Promise<string> => { const p = join(dir, `${revision}.zip`); return writeFile(p, makeZip({ 'index.json': { title: '国語 [2020-01-01]', format: 3, revision }, 'term_bank_1.json': [['a', '', '', '', 0, ['x'], 1, ''], ['b', '', '', '', 0, ['x'], 1, ''], ['c', '', '', '', 0, ['x'], 1, ''], ['a', 'pitch', '', '', 0, ['x'], 1, '']], 'term_meta_bank_1.json': [['a', 'pitch', { reading: 'あ', pitches: [{ position: 0 }] }]] })).then(() => p) }
    const file = await save('c.json', exported(ALL))
    await own.add([await zip('10')])
    expect(await own.add([file])).toMatchObject({ same: 1, added: [{ title: '頻度' }] })
    expect(own.list().map((d) => d.title)).toEqual(['国語 [2020-01-01]', '頻度', 'JMdict'])
    await own.enable(own.list()[0].id, false)
    await own.add([await zip('1')])
    expect(await own.add([file])).toMatchObject({ same: 1, replaced: 1, added: [{ title: '国語', enabled: false }] })
    expect(own.list().map((d) => d.title)).toEqual(['国語', '頻度', 'JMdict'])
    expect((await readdir(join(dir, 'own'))).filter((n) => n.endsWith('.db'))).toHaveLength(2)
    await clean()
  })
  it('reads rows of any length across the pieces of a big file', async () => {
    const long = '長い説明。'.repeat(700_000)
    await own.add([await save('c.json', exported({ dictionaries: [{ title: 'L' }], terms: [term('L', '一', 'いち', 'x'), term('L', '長い', 'ながい', long), ...Array.from({ length: 30_000 }, (_, i) => term('L', `語${i}`, 'ご', '意味「」'.repeat(20)))] }))])
    expect(own.list()[0].entries).toBe(30_002)
    expect(own.lookup(['長い'], 'ながい')[0].entries[0].defs[0][0]).toBe(long)
    expect(own.lookup(['語29999'], 'ご')[0].entries[0].defs[0]).toEqual(['意味「」'.repeat(20)])
  })
  it('says what is wrong with other files, and leaves nothing behind', async () => {
    const whole = exported(ALL)
    const why = async (text: string): Promise<string> => (await own.add([await save('x.json', text)])).failed[0]?.error
    expect(await why(JSON.stringify({ version: 0, date: '', options: { profiles: [{ name: 'Default', options: { general: { a: [1] } } }] } }))).toContain('only the settings')
    for (const t of ['{"words":[{"token":"橋","status":5}]}', '[1,2,3]', '{}', '[[[[[[1]]]]]]', '{"a":{"b":{"c":{"d":{"e":1}}}}}']) expect(await why(t)).toContain("isn't a dictionary collection")
    for (const part of [0.3, 0.6, 0.9, 0.999]) expect(await why(whole.slice(0, Math.floor(whole.length * part)))).toContain('incomplete')
    expect(await why(whole.replace('"expression":"箸"', '"expression":箸'))).toContain('damaged')
    expect(await why(exported({}))).toContain('is empty')
    expect(own.list()).toHaveLength(1)
    expect(existsSync(join(dir, 'own')) ? await readdir(join(dir, 'own')) : []).toEqual([])
  })
})
