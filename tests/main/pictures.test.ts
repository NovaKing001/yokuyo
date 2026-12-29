import { mkdtempSync, readdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishTerm, fetchPicture, readCommons, searchPictures } from '../../src/main/picture-search'
import { Pictures } from '../../src/main/pictures'
import { findPicture, pictureQuery } from '../../src/shared/pictures'
import { fitted } from '../../src/renderer/src/pictures/shrink'

const jpeg = (n = 0) => new Uint8Array([0xff, 0xd8, 0xff, n]).buffer
const files = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.jpg'))

describe('pictures of words', () => {
  it('are kept, replaced, removed and put back', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'yokuyo-pictures-'))
    let told = 0
    const p = new Pictures(dir, () => told++)
    await p.load()
    const first = await p.save('傘', 'かさ', jpeg(1), { title: 'Umbrella', license: 'CC0', by: '' })
    expect(first.from).toEqual({ title: 'Umbrella', license: 'CC0' })
    const second = await p.save('傘', 'かさ', jpeg(2))
    expect(p.list()).toEqual([second])
    await p.restore(first)
    expect(p.list()).toEqual([first])
    await p.remove('傘', 'かさ')
    expect([p.list(), p.pathFor('傘', 'かさ'), files(dir).length]).toEqual([[], undefined, 2])
    await p.restore(second)
    expect([told, p.pathFor('傘', 'かさ')]).toEqual([5, join(dir, second.file)])
    const next = new Pictures(dir, () => {})
    await next.load()
    expect([next.list(), files(dir)]).toEqual([[second], [second.file]])
    await expect(next.restore(first)).rejects.toThrow('can’t be undone')
  })
  it('without a readable list no file is thrown away', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'yokuyo-pictures-'))
    const p = new Pictures(dir, () => {})
    await p.save('傘', 'かさ', jpeg())
    await writeFile(join(dir, 'pictures.json'), '{"pict')
    await new Pictures(dir, () => {}).load()
    expect(files(dir)).toHaveLength(1)
  })
  it('takes only JPEG files, and no path from outside', async () => {
    const p = new Pictures(mkdtempSync(join(tmpdir(), 'yokuyo-pictures-')), () => {})
    await expect(p.save('傘', 'かさ', new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow('isn’t a picture')
    await expect(p.save(' ', '', jpeg())).rejects.toThrow('no word')
    expect(p.path('../settings.json')).toBeUndefined()
    await expect(p.restore({ word: 'x', kana: '', file: '../../x.jpg' })).rejects.toThrow()
  })
  it('tells words apart by their reading, when it is known', () => {
    const all = [{ word: '辛い', kana: 'からい', file: 'a' }, { word: '辛い', kana: 'つらい', file: 'b' }, { word: '志喜屋', kana: '', file: 'c' }]
    expect(findPicture(all, '辛い', 'つらい')?.file).toBe('b')
    expect(findPicture(all, '志喜屋', 'しきや')?.file).toBe('c')
    expect(findPicture(all.slice(0, 1), '辛い', 'つらい')).toBeUndefined()
  })
  it('are made smaller, never larger', () => {
    expect(fitted(4000, 2000)).toEqual({ width: 900, height: 450 })
    expect(fitted(300, 200)).toEqual({ width: 300, height: 200 })
    expect(fitted(9000, 1)).toEqual({ width: 900, height: 1 })
    expect(fitted(0, 0)).toEqual({ width: 900, height: 900 })
  })
})

const page = (index: number, title: string) => ({ index, title: `File:${title}.jpg`, imageinfo: [{ thumburl: `https://t/330px-${title}`, responsiveUrls: { 2: `https://t/960px-${title}` }, descriptionurl: 'https://c/x', extmetadata: { Artist: { value: '<a href="//x">Some  One</a>' }, LicenseShortName: { value: 'CC0' } } }] })
describe('searching for pictures', () => {
  it('adds the words of the user on Google and Bing, once', () => {
    expect(pictureQuery('bing', '傘', ' イラスト ')).toBe('傘 イラスト')
    expect(pictureQuery('google', '傘 イラスト', 'イラスト')).toBe('傘 イラスト')
    expect(pictureQuery('google', '傘', ' ')).toBe('傘')
    expect(pictureQuery('irasutoya', '傘', 'イラスト')).toBe('傘')
  })
  it('searches by the English meaning, and keeps the order', async () => {
    const asked: string[] = []
    const fetch = async (url: string) => { asked.push(new URL(url).searchParams.get('gsrsearch')!); return Response.json({ query: { pages: [page(2, 'b'), page(1, 'a'), page(3, 'gone')] } }) }
    const found = await searchPictures(fetch, async (u) => (u.includes('gone') ? undefined : `data:${u}`), '傘"', 'umbrella, parasol; something')
    expect(asked).toEqual(['filetype:bitmap umbrella'])
    expect(found.map((f) => [f.thumb, f.large])).toEqual([['data:https://t/330px-a', 'https://t/960px-a'], ['data:https://t/330px-b', 'https://t/960px-b']])
    expect(found[0].from).toEqual({ title: 'a', by: 'Some One', license: 'CC0', url: 'https://c/x' })
  })
  it('waits once when asked to, and then says that Wikimedia is busy', async () => {
    let n = 0
    const busy = (after: string) => async () => { n++; return new Response('slow down', { status: 429, headers: { 'retry-after': after } }) }
    await expect(searchPictures(busy('1'), async () => '', '傘')).rejects.toThrow('busy')
    expect(n).toBe(2)
    await expect(searchPictures(busy('33'), async () => '', '傘')).rejects.toThrow('busy')
    expect(n).toBe(3)
    expect(readCommons({ error: { code: 'too-busy' } })).toBeNull()
    expect(readCommons({ batchcomplete: true })).toEqual([])
  })
  it('makes a word to search of a meaning', () => {
    expect(englishTerm('to eat, to live on')).toBe('eat')
    expect(englishTerm('(polite) the bridge; x')).toBe('bridge')
  })
  it('takes pictures only', async () => {
    const as = (type: string, status = 200) => async () => new Response('x', { status, headers: { 'content-type': type } })
    expect((await fetchPicture(as('image/webp; a=b'), 'https://x/y')).type).toBe('image/webp')
    await expect(fetchPicture(as('text/html'), 'https://x/y')).rejects.toThrow('leads to a page')
    await expect(fetchPicture(as('image/png', 403), 'https://x/y')).rejects.toThrow('Copy it')
    await expect(fetchPicture(as('image/png'), 'file:///etc/passwd')).rejects.toThrow('address of a picture')
  })
})
