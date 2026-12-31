import { existsSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { FarSound } from '../../src/main/jellyfin/far-sound'

const page = (sec: number) => { const b = Buffer.alloc(300, 1); b.write('OggS'); b.writeBigInt64LE(BigInt(sec * 48000), 6); return b }
const dirOf = () => mkdtemp(join(tmpdir(), 'yokuyo-'))
/** gives out parts when told to */
function tap() {
  const parts: (Uint8Array | null)[] = []
  let go = () => {}
  const push = (p: Uint8Array | null) => { parts.push(p); go() }
  const open = async (signal: AbortSignal) => (async function* () {
    signal.addEventListener('abort', () => push(null))
    for (;;) { while (!parts.length) await new Promise<void>((r) => { go = r }); const p = parts.shift()!; if (!p) return; yield p }
  })()
  return { push, open }
}

it('says how far the sound reaches, also when a page is cut in two', async () => {
  const t = tap(), dir = await dirOf(), s = new FarSound(dir, t.open)
  expect(await s.reaches(1, 20)).toBe(false)
  const all = Buffer.concat([page(0), page(30), page(61), page(90)])
  t.push(all.subarray(0, 604))
  const wait = s.reaches(60, 2000)
  t.push(all.subarray(604))
  expect(await wait).toBe(true)
  expect(await s.reaches(80, 20)).toBe(false)
  t.push(null)
  expect(await s.reaches(500, 500)).toBe(true)
  expect((await readFile(s.file)).equals(all)).toBe(true)
  s.close()
  await expect.poll(() => existsSync(dir)).toBe(false)
})
it('lets go at once when the video is left, and leaves nothing behind', async () => {
  const t = tap(), dir = await dirOf(), s = new FarSound(dir, t.open)
  t.push(page(1))
  const wait = s.reaches(60, 5000)
  s.close()
  expect(await wait).toBe(false)
  await expect.poll(() => existsSync(dir)).toBe(false)
})
it('gives up when the server can’t', async () => {
  const s = new FarSound(await dirOf(), async () => { throw new Error('no') })
  expect(await s.reaches(1, 1000)).toBe(false)
})
