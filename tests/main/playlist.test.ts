import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { PlaylistLine } from '../../src/shared/types'
import { Playlist } from '../../src/main/playlist'

let dir: string
let file: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'list-')); file = join(dir, 'playlist.json') })
afterEach(() => rm(dir, { recursive: true, force: true }))
const line: PlaylistLine = { id: '1', mediaId: 'm', cueId: 'c', cueText: 'はい', cueStart: 1, cueEnd: 2, addedAt: 3 }

it('keeps the lines and their order', async () => {
  const list = new Playlist(file)
  await list.load()
  expect(list.list()).toEqual([])
  const lines = [{ ...line, id: '2', part: { range: { from: 0, to: 1 }, text: 'は' } }, line]
  await list.save(lines)
  const again = new Playlist(file)
  await again.load()
  expect(again.list()).toEqual(lines)
})

it('drops what makes no sense', async () => {
  await writeFile(file, JSON.stringify([line, null, 4, { ...line, cueStart: 'x' }, { ...line, part: { range: { from: 3, to: 1 }, text: 'は' } }, { ...line, extra: 1 }]))
  const list = new Playlist(file)
  await list.load()
  expect(list.list()).toEqual([line, line])
  await expect(list.save('no')).rejects.toThrow()
  await expect(list.save(Array(501).fill(line))).rejects.toThrow(/full/)
  await writeFile(file, 'broken')
  await list.load()
  expect(list.list()).toEqual([])
  expect(await readFile(`${file}.corrupt`, 'utf8')).toBe('broken')
})
