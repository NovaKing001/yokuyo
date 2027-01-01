import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Known } from '../../src/main/known'
import { readListFile } from '../../src/main/known-list'
import { readWordList } from '@shared/word-list'
import { findLevel, wordLevel } from '../../src/renderer/src/lib/known'
import type { KnownChange } from '@shared/types'
import { makeZip } from './zip'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'known-list-')) })
const file = async (name: string, content: string | Uint8Array) => { const p = join(dir, name); await writeFile(p, content); return p }

describe('a file with words', () => {
  it('is read in the encodings that Japanese files come in', async () => {
    const sjis = Uint8Array.from([0x90, 0x48, 0x82, 0xd7, 0x82, 0xe9, 0x0a, 0x94, 0x4c, 0x0a]) // 食べる, 猫
    expect((await readListFile(await file('a.txt', sjis))).files[0].text).toBe('食べる\n猫\n')
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('食べる\t eat\n', 'utf16le')])
    expect(readWordList((await readListFile(await file('b.csv', utf16))).files).words.map((w) => w.word)).toEqual(['食べる'])
  })
  it('may be a .zip with one list for each status', async () => {
    const zip = makeZip({ 'known.csv': 'dictForm,secondary,hasCard\n"猫","ねこ",1', 'learning.csv': 'dictForm,secondary,hasCard\n"犬","いぬ",1', '__MACOSX/._known.csv': 'x', 'readme.md': 'x' })
    const { name, files } = await readListFile(await file('wordlists.zip', zip))
    expect(name).toBe('wordlists.zip')
    expect(files.map((f) => f.name)).toEqual(['known.csv', 'learning.csv'])
    expect(readWordList(files).words).toEqual([{ word: '猫', level: 5 }, { word: '犬', level: 2 }])
  })
  it('says what is wrong with any other', async () => {
    await expect(readListFile(await file('a.xlsx', 'x'))).rejects.toThrow('can’t read spreadsheets')
    await expect(readListFile(await file('a.pdf', 'x'))).rejects.toThrow('that kind of file')
    await expect(readListFile(await file('a.zip', 'x'))).rejects.toThrow('damaged')
    await expect(readListFile(await file('b.zip', makeZip({ 'a.md': 'x' })))).rejects.toThrow('no list of words')
  })
})

describe('the words of a list', () => {
  const open = async (said: KnownChange[] = []) => {
    const k = new Known({ dir, call: async () => { throw new Error('no Anki') }, settings: () => ({ on: true, anki: false, deck: '', fields: {} }), changed: (e) => said.push(e) })
    await k.load()
    return k
  }
  it('stay, are added to, and can be taken back', async () => {
    const said: KnownChange[] = []
    const k = await open(said)
    expect(await k.addList([['猫', 5], ['犬', 2], ['', 5], ['魚', 0], ['鳥', 9 as never]])).toEqual({ words: 2, fresh: 2 })
    expect(said.at(-1)?.words?.list).toEqual({ 猫: 5, 犬: 2 })
    expect(await k.addList([['犬', 5], ['馬', 5]])).toEqual({ words: 2, fresh: 1 })
    expect((await open()).words().list).toEqual({ 猫: 5, 犬: 5, 馬: 5 })
    await k.undoList()
    await k.undoList() // once only
    expect((await open()).words().list).toEqual({ 猫: 5, 犬: 2 })
    await k.forgetList()
    expect((await open()).status().list).toBeNull()
    await k.undoList()
    expect((await open()).status().list?.words).toBe(2)
    await expect(k.addList([])).rejects.toThrow('no words')
  })
  it('count after marks made by hand, and before asbplayer and Anki', () => {
    const words = { own: { 猫: 1 }, list: { 猫: 5, 犬: 5, 強く: 2, 強い: 5 }, asb: { 犬: 2, 鳥: 3 }, asbBase: {}, anki: { 犬: 1 } } as const
    expect(findLevel(words, ['猫'])).toEqual({ level: 1, source: 'own' })
    expect(findLevel(words, ['犬'])).toEqual({ level: 5, source: 'list' })
    expect(findLevel(words, ['鳥'])).toEqual({ level: 3, source: 'asb' })
    expect(wordLevel(words, ['強く', '強い'])).toEqual({ level: 5, source: 'list' })
    const pieces = { own: {}, list: { 自分で: 5 }, asb: { 自分: 2 }, asbBase: {}, anki: {}, pieces: { 自分: ['自分で'] } } as const
    expect(findLevel(pieces as never, ['自分'])).toEqual({ level: 5, source: 'list' })
  })
})
