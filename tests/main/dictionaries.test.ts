import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DefElement } from '@shared/types'
import { Dictionaries, type Convert } from '../../src/main/dictionaries'
import { cleanDefinition, glossOf, plainText } from '../../src/main/dictionaries/content'
import { defsToHtml } from '../../src/main/dictionaries/html'
import { convertFile } from '../../src/main/dictionaries/collection'
import { accentOf, frequencyOf, importDictionary, readingKey } from '../../src/main/dictionaries/import'
import { makeZip } from './zip'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** Made up for these tests. */
const KOKUGO = {
  'index.json': { title: 'テスト国語辞典', format: 3, revision: '1', author: 'テスト', description: 'テスト用' },
  'tag_bank_1.json': [['名', 'partOfSpeech', 0, '名詞', 0]],
  'term_bank_1.json': [
    ['橋', 'はし', '名', '', 5, ['はし【橋】\n川などの上にかけて、人や車が渡れるようにしたもの。'], 1, ''],
    ['箸', 'はし', '', '', 4, ['食べ物をはさむ、二本の細い棒。'], 2, ''],
    ['きれい', '', '', '', 1, ['美しいようす。'], 3, ''],
    ['にっぽん', '', '', '', 1, ['日本の国の名。'], 3, ''],
    ['猫に小判', 'ねこにこばん', '', '', 1, ['値打ちの分からない人に貴重な物を与えても役に立たないこと。'], 4, ''],
  ],
  'term_bank_2.json': [['長い', 'ながい', '', 'adj-i', 0, [{ type: 'structured-content', content: [{ tag: 'div', content: 'ながい【長い】' }, { tag: 'div', content: 'あ'.repeat(900) }] }], 5, '']],
  'img/kigo.png': new Uint8Array(PNG),
}
const ACCENTS = {
  'index.json': { title: 'テストアクセント', format: 3, revision: 'a' },
  'term_meta_bank_1.json': [['橋', 'pitch', { reading: 'はし', pitches: [{ position: 2 }, { position: 'LHH' }, { position: 9 }] }], ['橋', 'freq', 12], ['猫に小判', 'pitch', { reading: 'ねこにこばん', pitches: [{ position: 1 }] }]],
}

let dir: string
let own: Dictionaries
const convert: Convert = (source, to, onProgress) => convertFile(source, to, onProgress)
const zip = async (name: string, files: Parameters<typeof makeZip>[0]): Promise<string> => { const p = join(dir, name); await writeFile(p, makeZip(files)); return p }
const make = async (): Promise<Dictionaries> => { const d = new Dictionaries(join(dir, 'own'), convert, () => {}, () => {}); await d.load(); return d }
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-')); own = await make() })
afterEach(async () => { own.closeAll(); await rm(dir, { recursive: true, force: true }) })

describe('added dictionaries', () => {
  it('come before the English meanings, and are found by word and reading', async () => {
    const r = await own.add([await zip('a.zip', KOKUGO), await zip('b.zip', ACCENTS)])
    expect(r.failed).toEqual([])
    expect(own.list().map((d) => [d.title, d.entries, d.pitches])).toEqual([['テスト国語辞典', 6, 0], ['テストアクセント', 0, 3], ['JMdict', 0, 0]])
    const [kokugo, accents] = own.lookup(['橋'], 'はし')
    expect(kokugo.entries).toHaveLength(1)
    expect(kokugo.entries[0]).toMatchObject({ term: '橋', tags: [{ name: '名', note: '名詞' }] })
    expect(accents.accents).toEqual([2, 0])
    // the other spelling, the other reading, and words only written in kana
    expect(own.lookup(['綺麗', '奇麗'], 'きれい')[0].entries[0].term).toBe('きれい')
    expect(own.lookup(['ハシ'], 'ハシ')[0].entries.map((e) => e.term)).toEqual(['橋', '箸'])
    expect(own.lookup(['橋'], 'きょう')[0].entries[0].term).toBe('橋')
    expect(own.lookup(['ない語'], 'ないご')).toEqual([])
    expect(plainText(own.lookup(['長い'], 'ながい')[0].entries[0].defs[0])).toContain('あ'.repeat(900))
  })
  it('hold what the learner wrote, for words with and without an entry', async () => {
    await own.add([await zip('a.zip', KOKUGO)])
    await own.define('竈門', 'かまど', 'A family name.\nFrom a story.')
    expect(own.list()[0]).toMatchObject({ id: 'mine', mine: true, enabled: true, entries: 1 })
    const [mine] = own.lookup(['竈門'], 'かまど')
    expect(mine.entries).toEqual([{ term: '竈門', reading: 'かまど', defs: [['A family name.\nFrom a story.']], tags: [] }])
    expect(own.known(['竈門', 'ない語'])).toEqual(['竈門'])
    expect(own.search('かま')).toEqual([{ word: '竈門', kana: 'かまど' }])
    expect(own.glosses([{ words: ['竈門'], kana: 'かまど' }])[0]).toContain('A family name.')
    expect(defsToHtml(mine.entries[0].defs)).toBe('A family name.<br>From a story.')
    // the reading may be left out, and then fits any
    await own.define('橋', '', 'My note')
    expect(own.lookup(['橋'], 'はし').map((f) => f.title)).toEqual(['Your definitions', 'テスト国語辞典'])
    // it is still there after a restart, and in its place
    await own.move('mine', 1)
    own.closeAll(); own = await make()
    expect(own.list().map((d) => d.title)).toEqual(['テスト国語辞典', 'Your definitions', 'JMdict'])
    // another reading and text take the place of the old one
    await own.define('竈門', 'カマド', 'A name', 'かまど')
    expect(own.lookup(['竈門'], 'かまど').flatMap((f) => f.entries.map((e) => [e.reading, e.defs]))).toEqual([['カマド', [['A name']]]])
    // written while the list is off: the old text is kept, and the list is on again
    await own.enable('mine', false)
    expect(own.known(['竈門'])).toEqual([])
    await own.define('竈門', 'カマド', 'More')
    expect(own.lookup(['竈門'], '')[0].entries[0].defs).toEqual([['A name\nMore']])
    await expect(own.define('竈門', 'kamado', 'x')).rejects.toThrow('hiragana')
    // the last one takes the list with it
    await own.define('竈門', 'カマド', '', 'カマド')
    await own.define('橋', '', '', '')
    expect(own.list().map((d) => d.id)).not.toContain('mine')
    await own.define('橋', '', 'My note')
    await own.remove('mine')
    own.closeAll(); own = await make()
    expect(own.lookup(['橋'], 'はし').map((f) => f.title)).toEqual(['テスト国語辞典'])
  })
  it('are searched by how a word begins', async () => {
    await own.add([await zip('a.zip', KOKUGO)])
    expect(own.search('猫に')).toEqual([{ word: '猫に小判', kana: 'ねこにこばん' }])
    expect(own.search('ハシ').map((w) => w.word).sort()).toEqual(['橋', '箸'].sort())
    for (const q of ['', '%', "'; DROP TABLE term; --", '_']) expect(own.search(q), q).toEqual([])
  })
  it('give the short meaning in the chosen order', async () => {
    await own.add([await zip('a.zip', KOKUGO)])
    const id = own.list()[0].id
    const bridge = [{ words: ['橋'], kana: 'はし', meaning: 'bridge' }, { words: ['犬'], kana: 'いぬ', meaning: 'dog' }]
    expect(own.glosses([{ words: ['橋'], kana: 'きょう', meaning: 'bridge' }])).toEqual(['bridge'])
    expect(own.glosses(bridge)).toEqual(['川などの上にかけて、人や車が渡れるようにしたもの。', 'dog'])
    await own.move(id, 1)
    expect(own.glosses(bridge)).toEqual(['bridge', 'dog'])
    await own.enable('english', false)
    expect(own.glosses(bridge)[1]).toBe('')
    await own.enable(id, false)
    expect(own.lookup(['橋'], 'はし')).toEqual([])
  })
  it('stay as they were after a restart, also when the list is lost', async () => {
    await own.add([await zip('a.zip', KOKUGO), await zip('b.zip', ACCENTS)])
    await own.enable('english', false)
    await own.move('english', -2)
    const before = own.list()
    own.closeAll()
    own = await make()
    expect(own.list()).toEqual(before)
    own.closeAll()
    await writeFile(join(dir, 'own', 'dictionaries.json'), '{broken')
    await writeFile(join(dir, 'own', 'x.db.part'), 'half')
    own = await make()
    expect(own.list().map((d) => d.title).sort()).toEqual(before.map((d) => d.title).sort())
    expect(existsSync(join(dir, 'own', 'x.db.part'))).toBe(false)
  })
  it('take the place of an older edition, and leave nothing behind when removed', async () => {
    await own.add([await zip('a.zip', KOKUGO)])
    await own.move(own.list()[0].id, 1)
    await own.add([await zip('a2.zip', { ...KOKUGO, 'index.json': { ...KOKUGO['index.json'], title: 'テスト国語辞典 [2026-12-27]', revision: '2' } })])
    expect(own.list().map((d) => [d.title, d.revision])).toEqual([['JMdict', undefined], ['テスト国語辞典 [2026-12-27]', '2']])
    await own.remove(own.list()[1].id)
    await own.remove('english')
    expect(own.list().map((d) => d.id)).toEqual(['english'])
    expect((await readdir(join(dir, 'own'))).filter((n) => n.includes('.db'))).toEqual([])
  })
  it('say how common a word is, also when they hold nothing else', async () => {
    const r = await own.add([
      await zip('b.zip', ACCENTS),
      await zip('f.zip', { 'index.json': { title: 'Ranks', format: 3 }, 'term_meta_bank_1.json': [
        ['橋', 'freq', { reading: 'はし', frequency: { value: 440, displayValue: '440㋕' } }], ['橋', 'freq', { reading: 'きょう', frequency: 9000 }], ['きれい', 'freq', '812/5000'], ['綺麗', 'freq', { value: 2100 }], ['ハシ', 'freq', { reading: 'ハシ', frequency: 7 }],
      ] }),
      await zip('g.zip', { 'index.json': { title: 'Counts', format: 3, frequencyMode: 'occurrence-based' }, 'term_meta_bank_1.json': [['橋', 'freq', 55]] }),
    ])
    expect(r.failed).toEqual([])
    expect(own.list().map((d) => [d.title, d.entries, d.frequencies, d.counts])).toContainEqual(['Ranks', 0, 5, undefined])
    const shown = (words: string[], kana: string) => Object.fromEntries(own.frequencies(words, kana).map((f) => [f.title, f.shown]))
    expect(shown(['橋'], 'はし')).toEqual({ Ranks: '440㋕', Counts: '55', テストアクセント: '12' })
    expect(shown(['橋'], 'きょう')).toMatchObject({ Ranks: '9000' })
    // the way it is usually written goes first
    expect(shown(['綺麗', 'きれい'], 'きれい')).toEqual({ Ranks: '2100' })
    expect(shown(['奇麗', 'きれい'], 'きれい')).toEqual({ Ranks: '812/5000' })
    expect(shown(['ハシ'], 'ハシ')).toEqual({ Ranks: '7' })
    expect(own.frequencies(['橋'], 'はし').find((f) => f.title === 'Counts')).toMatchObject({ value: 55, counts: true })
    expect(own.lookup(['橋'], 'はし').map((f) => f.title)).toEqual(['テストアクセント'])
  })
  it('read every way a frequency is written', () => {
    expect([5, '1234㋕', '★★', '❌100', { value: 3, displayValue: '3位' }, { displayValue: '77' }].map(frequencyOf)).toEqual([
      { value: 5, shown: '5' }, { value: 1234, shown: '1234㋕' }, { value: null, shown: '★★' }, { value: null, shown: '❌100' }, { value: 3, shown: '3位' }, { value: 77, shown: '77' },
    ])
    for (const bad of [null, undefined, '', ' ', {}, [], NaN, { value: { value: 1 } }]) expect(frequencyOf(bad)).toBeNull()
  })
  it('explain what is wrong with a file, and go on with the next', async () => {
    const bad = join(dir, 'no.zip')
    await writeFile(bad, 'not a zip at all')
    const half = join(dir, 'half.zip')
    await writeFile(half, makeZip(KOKUGO).subarray(0, 400))
    const r = await own.add([
      bad, half, await zip('other.zip', { 'readme.txt': 'x' }), await zip('broken.zip', { ...KOKUGO, 'term_bank_1.json': '[[' }),
      await zip('freq.zip', { 'index.json': { title: 'F', format: 3 }, 'term_meta_bank_1.json': [['橋', 'freq', null], ['橋', 'other', 1]] }),
      await zip('new.zip', { ...KOKUGO, 'index.json': { title: 'N', format: 9 } }), await zip('a.zip', KOKUGO),
    ])
    expect(r.failed.map((f) => f.name)).toEqual(['no.zip', 'half.zip', 'other.zip', 'broken.zip', 'freq.zip', 'new.zip'])
    expect(r.failed.every((f) => /[.]$/.test(f.error) && !/undefined|Error|SQL/.test(f.error))).toBe(true)
    expect(r.added).toHaveLength(1)
    expect((await readdir(join(dir, 'own'))).filter((n) => n.endsWith('.part'))).toEqual([])
  })
  it('hold their pictures, and give nothing else', async () => {
    await own.add([await zip('a.zip', KOKUGO)])
    const { id } = own.list()[0]
    expect(Buffer.from(own.image(id, 'img/kigo.png')!.bytes).equals(PNG)).toBe(true)
    expect(own.image(id, 'index.json')).toBeNull()
    expect(own.image('../own', 'img/kigo.png')).toBeNull()
  })
  it('read the first version of the format', async () => {
    await own.add([await zip('old.zip', { 'index.json': { title: '古い', version: 1 }, 'term_bank_1.json': [['犬', 'いぬ', '', '', 0, '動物。', '人に飼われる。']] })])
    expect(own.lookup(['犬'], 'いぬ')[0].entries[0].defs).toEqual([['動物。'], ['人に飼われる。']])
  })
})

describe('what is inside a definition', () => {
  const clean = (content: unknown) => cleanDefinition({ type: 'structured-content', content })
  it('is cut down to harmless parts', () => {
    expect(clean([{ tag: 'script', content: 'alert(1)' }, { tag: 'iframe', src: 'x' }])).toEqual(['alert(1)'])
    expect(clean({ tag: 'div', onclick: 'x()', dangerouslySetInnerHTML: { __html: 'x' }, style: { position: 'fixed', backgroundImage: 'url(x)', fontWeight: 'bold', fontSize: '400em' }, content: 'a' })).toEqual([{ tag: 'div', content: ['a'], style: { fontWeight: 'bold' } }])
    expect(clean({ tag: 'a', href: 'javascript:alert(1)', content: 'a' })).toEqual(['a'])
    expect(clean({ tag: 'a', href: 'file:///etc/passwd', content: 'a' })).toEqual(['a'])
    expect(clean({ tag: 'a', href: 'https://example.com/', content: 'a' })).toMatchObject([{ href: 'https://example.com/' }])
    expect(clean({ tag: 'a', href: '?query=%E7%8C%AB&wildcards=off', content: 'a' })).toMatchObject([{ look: '猫' }])
    expect((clean({ tag: 'img', path: 'a.svg', width: 1, height: 1e9, sizeUnits: 'em' })[0] as DefElement).image).toEqual({ path: 'a.svg', width: 1, height: 40, em: true, alt: '' })
  })
  it('tells a sign in the text from a picture', () => {
    const img = (o: object) => (clean({ tag: 'img', ...o })[0] as DefElement).image
    // as 明鏡 and 旺文社 have them: no size, and only a name that says what they are
    expect(img({ path: 'gaiji/参考1.svg', data: { img: '', gaiji: '', class: 'gaiji', alt: '［参考］' } })).toEqual({ path: 'gaiji/参考1.svg', sign: true, alt: '［参考］' })
    expect(img({ path: 'gaiji/bs一.svg', data: { class: 'gaiji', alt: '3分の2' } })).toEqual({ path: 'gaiji/bs一.svg', sign: true, alt: '' })
    expect(img({ path: 'a/1.png', data: { class: 'gaiji' } })).toMatchObject({ sign: true })
    expect(defsToHtml([clean([{ tag: 'img', path: 'gaiji/参考1.svg', data: { alt: '［参考］' } }, '「明かす」と同語源。'])])).toBe('［参考］「明かす」と同語源。')
    expect(img({ path: 'images/006.jpg', data: { img: '', alt: '筋肉' } })).toEqual({ path: 'images/006.jpg', alt: '筋肉' })
    // the size of the file counts first, and a drawing without any gets Yomitan's
    expect(img({ path: 'gaiji/1.svg', height: 2, sizeUnits: 'em' })).toEqual({ path: 'gaiji/1.svg', height: 2, em: true, alt: '' })
    expect(img({ path: 'zu/1.svg' })).toEqual({ path: 'zu/1.svg', width: 100, alt: '' })
  })
  it('can neither be too deep nor too much', () => {
    let deep: unknown = 'x'
    for (let i = 0; i < 5000; i++) deep = { tag: 'div', content: deep }
    expect(JSON.stringify(clean(deep)).length).toBeLessThan(10_000)
    expect(clean(Array.from({ length: 100_000 }, () => 'x')).length).toBeLessThanOrEqual(20_000)
  })
  it('gives a short meaning without the headword or furigana', () => {
    expect(glossOf(['ねこ【猫】\nネコ科の動物。'], ['猫'])).toBe('ネコ科の動物。')
    expect(glossOf(clean([{ tag: 'div', content: '猫' }, { tag: 'div', content: [{ tag: 'ruby', content: ['動物', { tag: 'rt', content: 'どうぶつ' }] }, 'の名。'] }]), ['猫'])).toBe('動物の名。')
  })
  it('finds the first sense below word classes and origins', () => {
    const li = (...content: unknown[]) => ({ tag: 'li', content })
    expect(glossOf(clean([{ tag: 'details', content: [{ tag: 'summary', content: '語源' }, 'x'] }, { tag: 'ol', content: [li('橋の畔。', { tag: 'ul', content: li('例') }), li('二')] }]), [])).toBe('橋の畔。')
    expect(glossOf(clean({ tag: 'ul', content: li({ tag: 'span', content: '1-dan' }, { tag: 'ol', content: li({ tag: 'ul', content: [li('to eat'), li('to dine')] }, { tag: 'div', content: 'You should eat.' }) }) }), [])).toBe('to eat')
  })
  it('reads accents and readings in every usual form', () => {
    expect([0, 3, 'LHHL', 'HLL', 'LHH', -1, 1.5, 'x', null].map(accentOf)).toEqual([0, 3, 3, 1, 0, null, null, null, null])
    expect(readingKey('', 'コーヒー')).toBe('こーひー')
    expect(readingKey('あさ‐ひ', '朝日')).toBe('あさひ')
    expect(readingKey('', '朝日')).toBeNull()
  })
})
