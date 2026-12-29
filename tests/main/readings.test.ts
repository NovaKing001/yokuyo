import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Library } from '../../src/main/library'
import { readingsOf, shifted } from '../../src/shared/readings'
import type { Reading } from '../../src/shared/types'

let l: Library, id = '', track = '', dir = ''
const TEXT = 'あの方の\n方がいい'
const hand = (at: number, kana: string): Reading => ({ at, text: '方', kana, by: 'hand' })
const ear = (at: number, kana: string): Reading => ({ at, text: '方', kana, by: 'ear' })
const line = { text: TEXT, start: 1 }
const cues = () => l.cues(id, track)
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'yokuyo-'))
  l = new Library(join(dir, 'library.json'), join(dir, 'library'), () => undefined, () => ({ takeCount: 0 }), () => {})
  await l.load()
  const item = await l.add(await l.workDir(), { title: 'a', kind: 'audio', durationSec: 5, source: { type: 'sample' }, mediaFile: 'media.wav', subtitles: [{ label: 'Mine', lang: 'ja', origin: 'generated', cues: [{ id: 'c1', start: 1, end: 2, text: TEXT }] }] })
  id = item.id
  track = item.subtitles[0].id
})

describe('readings of a recording', () => {
  it('come back with the lines, and those by hand go first', async () => {
    expect((await cues())[0].heard).toBeUndefined()
    await l.readings.save(id, { ...line, heard: 'full', readings: [ear(2, 'かた')] })
    await l.readings.save(id, { ...line, heard: 'full', readings: [hand(2, 'がた'), ear(2, 'かた'), ear(5, 'かた')] })
    const [c] = await cues()
    expect(c.heard).toBe('full')
    expect(c.readings).toEqual([hand(2, 'がた'), ear(5, 'かた')])
    expect(readingsOf(c, false)).toEqual([hand(2, 'がた')])
  })
  it('are listened for again at another time, but stay when they were chosen by hand', async () => {
    await l.readings.save(id, { ...line, heard: 'full', readings: [hand(2, 'かた'), ear(5, 'かた')] })
    await l.setOffset(id, track, 500)
    const [c] = await cues()
    expect(c.heard).toBeUndefined()
    expect(c.readings).toEqual([hand(2, 'かた')])
  })
  it('go along when a line is split or joined', async () => {
    await l.readings.save(id, { ...line, readings: [hand(2, 'かた'), hand(5, 'ほう')] })
    await l.saveCues(id, 'Mine', 'ja', [{ id: 'a', start: 1, end: 1.5, text: 'あの方の' }, { id: 'b', start: 1.5, end: 2, text: '方がいい' }], track)
    expect((await cues()).map((c) => c.readings)).toEqual([[hand(2, 'かた')], [hand(0, 'ほう')]])
    await l.saveCues(id, 'Mine', 'ja', [{ id: 'c', start: 1, end: 3, text: 'え、あの方の' }], track)
    expect((await cues())[0].readings).toEqual([hand(4, 'かた')])
  })
  it('survive several changes at once, and nonsense in the file', async () => {
    await Promise.all([1, 2, 3].map((n) => l.readings.save(id, { text: `${n}方`, start: n, readings: [{ ...hand(1, 'かた') }] })))
    const file = join(l.readings['dirOf'](id), 'readings.json')
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(Object.keys(saved.hand)).toHaveLength(3)
    await writeFile(file, JSON.stringify({ hand: { [TEXT.replace('\n', ' ')]: [null, { at: 0, text: '方', kana: 'かた', by: 'hand' }, { at: 2, text: '方', kana: '<b>', by: 'hand' }] }, ear: 3 }))
    expect((await cues())[0].readings).toBeUndefined()
  })
  it('are found again in a piece of the line', () => {
    expect(shifted([hand(2, 'かた'), hand(5, 'ほう')], 4, ' 方が')).toEqual([hand(1, 'ほう')])
    expect(shifted([hand(2, 'かた')], -3, 'ほら、あの方')).toEqual([hand(5, 'かた')])
  })
})
