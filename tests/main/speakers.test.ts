import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Speakers } from '../../src/main/speakers'
import { Takes } from '../../src/main/takes'

const file = async () => join(await mkdtemp(join(tmpdir(), 'yokuyo-')), 'speakers.json')
const voice = { hz: 200, range: 8, pace: 7, voiced: 30 }

describe('speakers', () => {
  it('are kept with their recordings and voices', async () => {
    const f = await file(), changed = vi.fn(), s = new Speakers(f, changed)
    await s.load()
    const yui = await s.add('  Yui\n ', ['a', 'a', 'b'])
    expect(yui).toMatchObject({ name: 'Yui', mediaIds: ['a', 'b'], emulate: true })
    await s.update(yui.id, { voices: { a: voice, zzz: voice } })
    await s.update(yui.id, { voices: { b: { ...voice, hz: NaN } } })
    await s.update(yui.id, { emulate: false, name: ' ' })
    const again = new Speakers(f, () => {})
    await again.load()
    expect(again.list()).toEqual([{ ...yui, emulate: false, voices: { a: voice } }])
    expect(changed).toHaveBeenCalledTimes(4)
  })
  it('own a recording one at a time, and forget the voice in one that is taken away', async () => {
    const s = new Speakers(await file(), () => {})
    const yui = await s.add('Yui', ['a', 'b'])
    await s.update(yui.id, { voices: { a: voice, b: voice } })
    await s.add('Ken', ['b'])
    expect(s.list().map((x) => [x.name, x.mediaIds, Object.keys(x.voices)])).toEqual([['Yui', ['a'], ['a']], ['Ken', ['b'], []]])
    await s.remove(yui.id)
    expect(s.list()).toHaveLength(1)
    await expect(s.update(yui.id, {})).rejects.toThrow('no longer follow')
    await expect(s.add(' ', [])).rejects.toThrow('name')
  })
  it('survive a damaged file', async () => {
    const f = await file()
    await writeFile(f, JSON.stringify({ speakers: [null, { id: 'x' }, { id: 'y', name: 'Yui', mediaIds: ['a', 5], voices: { a: { hz: 'high' } } }, { id: 'z', name: 'Ken', mediaIds: ['a'] }] }))
    const s = new Speakers(f, () => {})
    await s.load()
    expect(s.list()).toMatchObject([{ name: 'Yui', mediaIds: ['a'], voices: {} }, { name: 'Ken', mediaIds: [] }])
  })
})

it('takes keep how close the voice was, and nothing that makes no sense', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yokuyo-')), t = new Takes(dir, () => {})
  const meta = { mediaId: 'a', cueId: 'c', cueText: '', cueStart: 0, cueEnd: 1, mode: 'shadow' as const, total: 80, grade: 'B' as const, parts: { melody: 1, rhythm: 1, sound: 1 }, morae: [] }
  const match = { score: 70, height: -2, shift: -12, pace: 1.1 }
  await t.save({ ...meta, voice: { ...match, range: NaN, targetHz: 100 } as never }, null)
  await t.save({ ...meta, voice: { score: 'x' } as never }, null)
  const again = new Takes(dir, () => {})
  await again.load()
  expect(again.list().map((x) => x.voice).sort()).toEqual([match, undefined])
  expect(await readFile(join(dir, 'takes.jsonl'), 'utf8')).not.toContain('targetHz')
})
