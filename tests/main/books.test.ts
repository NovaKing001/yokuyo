import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Book, NewBook } from '@shared/books'
import { Books } from '../../src/main/books'
import { decode } from '../../src/main/books/decode'
import { readPicture } from '../../src/main/books/picture'
import { flushWrites } from '../../src/main/store'
import { makeZip } from './zip'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const PAGE = `<html><head><title>x</title></head><body><p>${'吾輩は猫である。'.repeat(20)}</p></body></html>`
const EPUB = { mimetype: 'application/epub+zip', 'META-INF/container.xml': '<container/>', 'OPS/a.opf': '<package/>', 'OPS/a.xhtml': PAGE, 'OPS/a.css': 'p{}', 'OPS/pic/a.png': new Uint8Array(PNG), 'OPS/pic/fake.jpg': 'no picture', 'OPS/x.js': 'alert(1)', 'OPS/a.mp3': 'x' }
const BOOK: NewBook = {
  title: ' 猫\nの本 ', author: '漱石', kind: 'text', contents: [{ title: '一', level: 1, place: { chapter: 1, block: 0, at: 0 } }, { title: 'nowhere', level: 1, place: { chapter: 9, block: 0, at: 0 } }],
  chapters: [{ blocks: [{ type: 'p', runs: ['吾輩は', { text: '猫', ruby: 'ねこ' }, 'である。Neko'] }, { type: 'rule' }] }, { blocks: [{ type: 'h', level: 1, runs: ['一'] }, { type: 'p', runs: ['猫と猫とNEKO'] }] }],
}

let dir: string
let books: Books
let told: Book[][]
const make = async (): Promise<Books> => { const b = new Books(join(dir, 'books'), (all) => told.push(all)); await b.load(); return b }
const file = async (name: string, data: string | Uint8Array): Promise<string> => { const p = join(dir, name); await writeFile(p, data); return p }
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-')); told = []; books = await make() })
afterEach(async () => { await flushWrites(); await rm(dir, { recursive: true, force: true }) })

describe('reading files', () => {
  it('hands over the texts of an EPUB, and only names and sizes of its real pictures', async () => {
    const [s] = await books.read([await file('a.epub', makeZip(EPUB))])
    if (s.kind !== 'epub') throw new Error(JSON.stringify(s))
    expect(Object.keys(s.files).sort()).toEqual(['META-INF/container.xml', 'OPS/a.css', 'OPS/a.opf', 'OPS/a.xhtml'])
    expect(s.images).toEqual({ 'OPS/pic/a.png': { width: 1, height: 1 } })
    await books.forget(s.id)
    expect(await readdir(join(dir, 'books', '.work'))).toEqual([])
  })
  it('refuses what it can not open, with a reason for each file', async () => {
    const enc = (uri: string, how = 'http://www.w3.org/2001/04/xmlenc#aes128-cbc') => `<encryption><enc:EncryptedData><enc:EncryptionMethod Algorithm="${how}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`
    const manga = { 'a.opf': '<meta property="rendition:layout">pre-paginated</meta>', 'nav.xhtml': `<nav>${'目次'.repeat(99)}</nav>`, ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [[`${i}.xhtml`, `<html><head><title>${'長い題名'.repeat(9)}</title></head><body><img src="${i}.png"/>${i}</body></html>`], [`${i}.png`, new Uint8Array(PNG)]]).flat()) }
    const cases: [string, string | Uint8Array, RegExp][] = [
      ['drm.epub', makeZip({ ...EPUB, 'META-INF/encryption.xml': enc('OPS/a.xhtml') }), /copy-protected/],
      ['manga.epub', makeZip(manga), /pictures only/],
      ['cut.epub', makeZip(EPUB).subarray(0, 300), /damaged/],
      ['none.epub', '', /damaged/],
      ['other.epub', makeZip({ 'a.txt': 'x' }), /isn’t an EPUB/],
      ['out.epub', makeZip({ ...EPUB, '../../evil.xhtml': 'x' }), /damaged/],
      ['a.pdf', '%PDF', /can’t read this kind/],
    ]
    for (const [name, data, why] of cases) {
      const [s] = await books.read([await file(name, data)])
      expect(s, name).toMatchObject({ kind: 'error', name, error: expect.stringMatching(why) })
    }
    expect(await books.read([join(dir, 'gone.epub')])).toMatchObject([{ kind: 'error' }])
    const fonts = await books.read([await file('f.epub', makeZip({ ...EPUB, 'META-INF/encryption.xml': enc('OPS/f.otf') })), await file('g.epub', makeZip({ ...EPUB, 'META-INF/encryption.xml': enc('OPS/f.bin', 'http://www.idpf.org/2008/embedding') }))])
    expect(fonts.map((s) => s.kind)).toEqual(['epub', 'epub'])
  })
  it('does not unpack more than a book can have, whatever the file claims', async () => {
    const big = makeZip({ ...EPUB, 'OPS/bomb.xhtml': Buffer.alloc(30 * 1024 * 1024) })
    expect(big.length).toBeLessThan(100_000)
    expect(await books.read([await file('b.epub', big)])).toMatchObject([{ kind: 'error', error: 'This book is too big for Yokuyo.' }])
    // the same file, but it says that this page has 10 bytes
    const lie = Buffer.from(big)
    const size = Buffer.alloc(4); size.writeUInt32LE(30 * 1024 * 1024)
    for (let at = lie.indexOf(size); at >= 0; at = lie.indexOf(size, at + 1)) lie.writeUInt32LE(10, at)
    expect(await books.read([await file('l.epub', lie)])).toMatchObject([{ kind: 'error', error: expect.stringMatching(/damaged/) }])
  })
  it('finds the encoding of texts and web pages', async () => {
    const text = '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。'
    // made with iconv, because Node only reads these
    const sjis = Buffer.from('8ce1947982cd944c82c582a082e98142', 'hex')
    const euc = Buffer.from('b8e3c7dacfc0c7ada4c7a4a2a4eba1a3', 'hex')
    expect(decode(sjis, false)).toEqual({ text: '吾輩は猫である。', encoding: 'shift_jis' })
    expect(decode(euc, false).encoding).toBe('euc-jp')
    expect(decode(Buffer.from(text), false)).toEqual({ text, encoding: 'utf-8' })
    expect(decode(Buffer.from(text, 'utf16le'), false)).toEqual({ text, encoding: 'utf-16le' })
    expect(decode(Buffer.from(`\ufeff${text}`, 'utf16le'), false)).toEqual({ text, encoding: 'utf-16le' })
    expect(decode(Buffer.concat([Buffer.from('<meta charset="Shift_JIS">'), sjis]), true)).toMatchObject({ encoding: 'shift_jis' })
    // says one thing and is another
    expect(decode(Buffer.from(`<meta charset="Shift_JIS">${text}`), true).encoding).toBe('utf-8')
    const [s] = await books.read([await file('a.txt', sjis)])
    expect(s).toMatchObject({ kind: 'text', encoding: 'shift_jis' })
    expect(await books.decode(s.id, 'euc-jp')).not.toContain('吾輩')
    await expect(books.decode(s.id, 'nonsense')).rejects.toThrow()
  })
  it('reads the size of pictures from their first bytes', () => {
    const jpg = Buffer.from('ffd8ffe000040000ffc0000b0800640032010111000000', 'hex')
    expect(readPicture(jpg)).toEqual({ ext: 'jpg', width: 50, height: 100 })
    expect(readPicture(Buffer.from('GIF89a\x05\x00\x07\x00\x00\x00', 'latin1'))).toEqual({ ext: 'gif', width: 5, height: 7 })
    expect(readPicture(Buffer.from('<?xml version="1.0"?><svg viewBox="0 0 20 30"></svg>'))).toEqual({ ext: 'svg', width: 20, height: 30 })
    const huge = Buffer.from(PNG); huge.writeUInt32BE(2e9, 16)
    expect(readPicture(huge)).toBeNull()
    for (const b of ['', 'ffd8', 'ffd8ffff', '52494646000000005745425056503858']) expect(readPicture(Buffer.from(b, 'hex'))).toBeNull()
  })
})

describe('the shelf', () => {
  it('stores a book, checks everything, and has it again after a restart', async () => {
    const made = await books.save({ ...BOOK, id: '../x', extra: 1 } as unknown as NewBook)
    expect(made).toMatchObject({ title: '猫 の本', author: '漱石', progress: 0, marks: [], chars: [12, 9] })
    expect(made.contents).toEqual([BOOK.contents[0]])
    expect(made.id).toMatch(/^[0-9a-f]{12}$/)
    expect(await books.chapter(made.id, 1)).toEqual(BOOK.chapters[1])
    for (const i of [2, -1, 0.5, '0/../info']) await expect(books.chapter(made.id, i as number)).rejects.toThrow()
    const mark = { place: { chapter: 1, block: 1, at: 2 }, text: '猫と', at: 5 }
    await books.update(made.id, { place: mark.place, progress: 7, marks: [mark, { place: { chapter: 99, block: 0, at: 0 }, text: '', at: 1 }], id: 'x', chars: [] } as never)
    await flushWrites()
    const [again] = await (await make()).list()
    expect(again).toEqual({ ...made, place: mark.place, progress: 1, marks: [mark] })
  })
  it('takes only pictures that came with the file, under names of its own', async () => {
    const [s] = await books.read([await file('a.epub', makeZip(EPUB))])
    const image = (name: string): NewBook => ({ ...BOOK, kind: 'epub', chapters: [{ blocks: [...BOOK.chapters[0].blocks, { type: 'image', image: name, alt: '' }, { type: 'p', runs: [{ sign: name, alt: '字' }] }] }] })
    await expect(books.save(image('/etc/passwd'), s.id)).rejects.toThrow(/makes no sense/)
    await expect(books.save(image('OPS/pic/a.png'))).rejects.toThrow()
    const made = await books.save({ ...image('OPS/pic/a.png'), cover: 'OPS/pic/a.png' }, s.id)
    expect(made.cover).toBe('p0.png')
    const at = books.image(made.id, 'p0.png')!
    expect(at.type).toBe('image/png')
    expect(await readFile(at.path)).toEqual(PNG)
    for (const n of ['info.json', '../p0.png', 'p0.png/', 'p0.html']) expect(books.image(made.id, n), n).toBeNull()
    expect(books.image('../..', 'p0.png')).toBeNull()
    await expect(books.save(BOOK, s.id)).rejects.toThrow(/Add it again/)
  })
  it('refuses nonsense and keeps nothing of it', async () => {
    const bad = [null, {}, { ...BOOK, title: ' ' }, { ...BOOK, chapters: [] }, { ...BOOK, chapters: 'x' }, { ...BOOK, chapters: [{ blocks: [{ type: 'script' }] }] }, { ...BOOK, chapters: [{ blocks: [{ type: 'p', runs: [5] }] }] }, { ...BOOK, kind: 'x' }]
    for (const b of bad) await expect(books.save(b as never), JSON.stringify(b)).rejects.toThrow()
    expect(await books.list()).toEqual([])
    const link = (to: unknown) => ({ text: 'a', to })
    const made = await books.save({ ...BOOK, chapters: [{ blocks: [{ type: 'p', runs: [link('javascript:alert(1)'), link('file:///etc/passwd'), link('https://a.example/x'), link({ chapter: 5, block: 0, at: 0 }), link({ chapter: 0, block: 0, at: 1 })] }] }] } as NewBook)
    expect((await books.chapter(made.id, 0)).blocks[0]).toEqual({ type: 'p', runs: [{ text: 'a' }, { text: 'a' }, link('https://a.example/x'), { text: 'a' }, link({ chapter: 0, block: 0, at: 1 })] })
  })
  it('searches without regard to furigana and capitals', async () => {
    const { id } = await books.save(BOOK)
    expect((await books.search(id, '猫')).map((h) => h.place)).toEqual([{ chapter: 0, block: 0, at: 3 }, { chapter: 1, block: 1, at: 0 }, { chapter: 1, block: 1, at: 2 }])
    expect(await books.search(id, 'neko')).toMatchObject([{ before: '吾輩は猫である。', hit: 'Neko', after: '' }, { hit: 'NEKO' }])
    expect(await books.search(id, ' ')).toEqual([])
  })
  it('keeps the counted words, and forgets everything with the book', async () => {
    const { id } = await books.save(BOOK)
    expect(await books.words(id)).toBeNull()
    await books.saveWords(id, { version: 1, words: [['猫', '猫', 3, 0]] })
    expect(await books.words(id)).toEqual({ version: 1, words: [['猫', '猫', 3, 0]] })
    await expect(books.saveWords(id, { version: 1, words: [['猫', '猫', -3, 9]] } as never)).rejects.toThrow()
    await books.remove(id)
    expect(await readdir(join(dir, 'books'))).toEqual(['.work'])
    expect(told.at(-1)).toEqual([])
    await expect(books.chapter(id, 0)).rejects.toThrow(/no longer/)
  })
  it('turns pages cheaply: many changes, few writes and few messages', async () => {
    const { id } = await books.save(BOOK)
    told = []
    await Promise.all(Array.from({ length: 200 }, (_, i) => books.update(id, { place: { chapter: 1, block: 1, at: i % 9 }, progress: i / 200 })))
    expect(told.length).toBe(0)
    await new Promise((r) => setTimeout(r, 500))
    expect(told.length).toBe(1)
    expect(JSON.parse(await readFile(join(dir, 'books', id, 'state.json'), 'utf8')).progress).toBe(0.995)
  })
  it('clears what was left over, and gets over a damaged book', async () => {
    const { id } = await books.save(BOOK)
    await mkdir(join(dir, 'books', '.work', 'old'), { recursive: true })
    await mkdir(join(dir, 'books', 'aaaaaaaaaaaa'))
    await writeFile(join(dir, 'books', 'aaaaaaaaaaaa', 'info.json'), '{')
    await writeFile(join(dir, 'books', id, 'state.json'), '[')
    expect((await (await make()).list()).map((b) => b.title)).toEqual(['猫 の本'])
    expect(await readdir(join(dir, 'books'))).not.toContain('.work')
  })
})
