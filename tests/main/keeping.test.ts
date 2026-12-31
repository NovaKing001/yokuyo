import { appendFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchFile, watchdog } from '../../src/main/download'
import { Library } from '../../src/main/library'
import { JsonLines } from '../../src/main/store'
import { cleanCueText } from '../../src/main/subtitles/clean'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'yokuyo-')) })
type Row = { n: number }
const rows = (path: string) => new JsonLines<Row>(path, (raw) => (typeof (raw as Row)?.n === 'number' ? (raw as Row) : null))

describe('a list with one entry per line', () => {
  it('loses only a line that was cut off', async () => {
    const path = join(dir, 'a.jsonl')
    await writeFile(path, '{"n":1}\n{"n":2')
    const file = rows(path)
    expect(await file.load()).toEqual([{ n: 1 }])
    await file.append({ n: 3 })
    expect(await rows(path).load()).toEqual([{ n: 1 }, { n: 3 }])
  })
  it('keeps what is added while it is written anew, and lines it does not know', async () => {
    const path = join(dir, 'a.jsonl')
    await writeFile(path, '{"n":1}\n{"later":true}\n')
    const file = rows(path), all = await file.load()
    const add = (n: number) => { all.push({ n }); return file.append({ n }) }
    await Promise.all([add(2), file.rewrite(() => all), add(3)])
    expect(new Set((await rows(path).load()).map((r) => r.n))).toEqual(new Set([1, 2, 3]))
    expect(await readFile(path, 'utf8')).toContain('{"later":true}')
  })
  it('never replaces a file that could not be read', async () => {
    const path = join(dir, 'a.jsonl')
    await mkdir(path) // reading a folder fails, as reading a file on a broken disk does
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const file = rows(path)
    expect(await file.load()).toEqual([])
    quiet.mockRestore()
    await expect(file.rewrite(() => [])).rejects.toThrow()
  })
})

describe('the library', () => {
  const open = async (root?: string) => { const l = new Library(join(dir, 'library.json'), join(dir, 'library'), () => root, () => ({ takeCount: 0 }), () => {}); await l.load(); return l }
  const add = async (l: Library, title: string, path?: string) => l.add(await l.workDir(), { title, kind: 'audio', durationSec: 5, source: path ? { type: 'local', path, sizeBytes: 3 } : { type: 'sample' }, subtitles: [{ label: 'Mine', lang: 'ja', origin: 'generated', cues: [{ id: 'c1', start: 1, end: 2, text: '雨' }] }], ...(path ? {} : { mediaFile: 'media.wav' }) })
  it('remembers a folder that is not there for the moment', async () => {
    const drive = join(dir, 'drive')
    const first = await open(drive), item = await add(first, 'On the drive')
    await rename(drive, `${drive}.off`)
    const without = await open()
    expect(without.list()).toEqual([])
    await add(without, 'Meanwhile')
    await rename(`${drive}.off`, drive)
    const back = await open()
    expect(back.list().map((i) => i.title).sort()).toEqual(['Meanwhile', 'On the drive'])
    expect(back.get(item.id)?.subtitles).toHaveLength(1)
  })
  it('brings subtitles back that were removed', async () => {
    const l = await open(), item = await add(l, 'a'), track = item.subtitles[0].id
    await l.update(item.id, { activeSubtitleId: track })
    await l.removeTrack(item.id, track)
    expect(l.get(item.id)!.subtitles).toEqual([])
    const again = await l.restoreTrack(item.id, track)
    expect(again.subtitles.map((s) => s.id)).toEqual([track])
    expect(again.activeSubtitleId).toBe(track)
    expect((await (await open()).cues(item.id, track)).map((c) => c.text)).toEqual(['雨'])
  })
  it('keeps that a video should show no signs, and takes only subtitles it has otherwise', async () => {
    const l = await open(), item = await add(l, 'a'), track = item.subtitles[0].id
    await l.update(item.id, { signsSubtitleId: 'none', translationSubtitleId: 'none' })
    expect((await open()).get(item.id)).toMatchObject({ signsSubtitleId: 'none' })
    expect(l.get(item.id)!.translationSubtitleId).not.toBe('none')
    await l.update(item.id, { signsSubtitleId: 'gone' })
    expect(l.get(item.id)!.signsSubtitleId).toBe('none')
    await l.update(item.id, { signsSubtitleId: track })
    expect(l.get(item.id)!.signsSubtitleId).toBe(track)
    await l.update(item.id, { signsSubtitleId: undefined })
    expect(l.get(item.id)!.signsSubtitleId).toBeUndefined()
  })
  it('takes a moved file back, and its neighbors with it', async () => {
    const at = (d: string, n: string) => join(dir, d, n)
    await mkdir(join(dir, 'old')); await mkdir(join(dir, 'new'))
    for (const n of ['a.ogg', 'b.ogg', 'c.ogg']) await writeFile(at('old', n), 'abc')
    const l = await open()
    const [a, b, c] = [await add(l, 'a', at('old', 'a.ogg')), await add(l, 'b', at('old', 'b.ogg')), await add(l, 'c', at('old', 'c.ogg'))]
    await rename(at('old', 'a.ogg'), at('new', 'renamed.ogg')); await rename(at('old', 'b.ogg'), at('new', 'b.ogg')); await rm(at('old', 'c.ogg'))
    await writeFile(at('new', 'c.ogg'), 'another one')
    await l.refresh()
    expect([a, b, c].map((i) => l.get(i.id)!.missing)).toEqual([true, true, true])
    await l.found(a.id, at('new', 'renamed.ogg'), 3)
    expect([a, b, c].map((i) => l.get(i.id)!.missing)).toEqual([undefined, undefined, true])
    await expect(l.found(c.id, at('new', 'b.ogg'), 3)).rejects.toThrow('already in your library')
  })
})

describe('downloads', () => {
  it('end when nothing arrives any more', async () => {
    const watch = watchdog(undefined, 30)
    await new Promise((r) => setTimeout(r, 20)); watch.feed()
    await new Promise((r) => setTimeout(r, 20)); expect(watch.signal.aborted).toBe(false)
    await new Promise((r) => setTimeout(r, 40)); expect(watch.signal.aborted).toBe(true)
  })
  it('go on where they stopped', async () => {
    const body = 'hello world', dest = join(dir, 'f'), asked: (string | undefined)[] = []
    await appendFile(`${dest}.part`, body.slice(0, 5))
    await fetchFile({ url: 'https://example.org/f', dest, what: 'it', signal: new AbortController().signal, hash: { algorithm: 'sha256', hex: 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9' },
      fetch: async (_u, init) => { asked.push((init?.headers as Record<string, string>).range); return new Response(body.slice(5), { status: 206 }) } })
    expect(asked).toEqual(['bytes=5-'])
    expect(await readFile(dest, 'utf8')).toBe(body)
  })
})

it('readings in 《》 are not part of the line', () => { expect(cleanCueText('雨《あめ》が降る')).toBe('雨が降る') })
