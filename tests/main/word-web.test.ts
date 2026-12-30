import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Drawings, Recordings, WordCache, pickDrawing, titleFits, wiktionarySounds } from '../../src/main/word-web'

const dir = () => mkdtempSync(join(tmpdir(), 'yokuyo-web-'))
const mp3 = new Uint8Array([0x49, 0x44, 0x33, 4, 5, 6])
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

describe('real recordings', () => {
  it('come from JapanesePod101 and are asked for once, also after a restart', async () => {
    const asked: string[] = []
    const fetch = async (url: string) => { asked.push(url); return new Response(mp3) }
    const at = dir()
    const r = new Recordings(new WordCache(at, 9), fetch)
    const [a, b] = await Promise.all([r.find('雨', 'あめ'), r.find('雨', 'あめ')])
    expect([a?.from, new Uint8Array(b!.bytes)]).toEqual(['JapanesePod101', mp3])
    const again = new Recordings(new WordCache(at, 9), fetch)
    await again.load()
    expect((await again.find('雨', 'あめ'))?.bytes.byteLength).toBe(6)
    expect(asked).toHaveLength(1)
    expect(new URL(asked[0]).searchParams.get('kanji')).toBe('雨')
  })
  it('try the other spellings, then Wiktionary with the same reading', async () => {
    const asked: string[] = []
    const r = new Recordings(new WordCache(dir(), 9), async (url) => {
      asked.push(decodeURIComponent(url))
      if (url.includes('api.php')) return Response.json({ parse: { wikitext: '{{ja-pron|じ|a=Ja-ji.oga}} {{ja-pron|とき|acc=2|a=Ja-toki.ogg}}' } })
      return url.includes('commons') ? new Response(new Uint8Array([0x4f, 0x67, 0x67, 0x53])) : new Response('not a sound')
    })
    expect((await r.find('時', 'とき', ['刻']))?.from).toBe('Wiktionary')
    expect(asked.map((u) => /kanji=(.)|page=(.)|(Ja-\w+)/.exec(u)?.slice(1).find(Boolean))).toEqual(['時', '刻', '時', 'Ja-toki'])
  })
  it('that nobody has are remembered, but not when a site was out of reach', async () => {
    let n = 0
    const none = async (url: string) => { n++; return url.includes('api.php') ? Response.json({ error: {} }) : new Response(null, { status: 404 }) }
    const r = new Recordings(new WordCache(dir(), 9), none)
    expect([await r.find('傘', 'かさ'), await r.find('傘', 'かさ'), n]).toEqual([null, null, 2])
    n = 0
    const away = new Recordings(new WordCache(dir(), 9), async () => { n++; throw new Error('offline') })
    expect([await away.find('傘', 'かさ'), await away.find('傘', 'かさ'), n]).toEqual([null, null, 4])
  })
  it('of Wiktionary belong to a reading, whatever else is in the brackets', () => {
    const text = '{{ja-pron|かさ|acc=1|acc_ref={{R:NHK|x}},DJR|a=File:Ja-kasa.ogg}}{{ja-pron|カラカサ|a=no.ogg}}{{audio|zh|zh-san.ogg}}{{ja-pron|さん}}'
    expect(wiktionarySounds(text, 'かさ')).toEqual(['Ja-kasa.ogg'])
    expect(wiktionarySounds(text, 'さん')).toEqual([])
  })
})

const entry = (title: string, thumb = `https://blogger.googleusercontent.com/img/b/x/s72-c/${title.length}.png`) => ({ title: { $t: title }, media$thumbnail: { url: thumb }, link: [{ rel: 'self', href: 'no' }, { rel: 'alternate', href: 'https://www.irasutoya.com/a' }] })
const feed = (...titles: string[]) => ({ feed: { entry: titles.map((t) => entry(t)) } })
describe('pictures that are found by themselves', () => {
  it('have the word in their title, and not only its letters', () => {
    expect(['傘のイラスト', 'いろいろな傘のイラスト', 'かぶる傘のイラスト', '傘をさす人のイラスト', '日傘のイラスト', '傘のイラスト文字'].map((t) => titleFits(t, '傘'))).toEqual([0, 0, 1, 2, null, null])
    expect([titleFits('時計のイラスト', '時'), titleFits('時そばのイラスト', '時'), titleFits('パンダのイラスト', 'パン'), titleFits('雷（かみなり）のイラスト', 'かみ'), titleFits('食べる人のイラスト', '食べる')]).toEqual([null, null, null, null, 2])
  })
  it('are the best of the list, in a useful size', () => {
    expect(pickDrawing(feed('ムラサキシメジのイラスト', '傘をさす人のイラスト', '折りたたみ傘のイラスト'), '傘')).toMatchObject({ title: '折りたたみ傘のイラスト', image: expect.stringContaining('/s400/'), url: 'https://www.irasutoya.com/a' })
    expect(pickDrawing({ feed: { entry: [entry('傘のイラスト', 'https://elsewhere.example/s72-c/a.png')] } }, '傘')).toBeNull()
    expect([pickDrawing({}, '傘'), pickDrawing(null, '傘')]).toEqual([null, null])
  })
  it('are kept, and go for good when they are not wanted', async () => {
    let n = 0
    const at = dir()
    const make = () => new Drawings(new WordCache(at, 9), async (url) => { n++; return url.includes('feeds') ? Response.json(feed('傘のイラスト')) : new Response(png) })
    const d = make()
    const found = await d.find('傘')
    expect(found?.from).toEqual({ title: '傘のイラスト', by: 'いらすとや', url: 'https://www.irasutoya.com/a' })
    expect([await d.find('傘'), n, d.path(found!.file), d.pathFor('傘')]).toEqual([found, 2, join(at, found!.file), join(at, found!.file)])
    expect(d.path('../settings.json')).toBeUndefined()
    await d.never('傘')
    const next = make()
    await next.load()
    expect([await next.find('傘'), next.pathFor('傘'), n, readdirSync(at)]).toEqual([null, undefined, 2, ['list.json']])
  })
  it('take only so much room', async () => {
    const at = dir()
    const c = new WordCache(at, 2)
    for (const w of ['a', 'b', 'c']) await c.put(w, { bytes: png, ext: 'png' })
    expect([c.get('a'), readdirSync(at).length]).toEqual([undefined, 3])
  })
})
