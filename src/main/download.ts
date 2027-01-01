import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { move } from './move'
import { CancelledError, UserError, isCancelled } from './errors'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** A connection that died without saying so would be waited for for ever. */
export const STALL_MS = 60_000
/** Aborts when nothing has arrived for a while; `feed` tells it that something has. */
export function watchdog(signal?: AbortSignal, ms = STALL_MS): { signal: AbortSignal; feed(): void; stop(): void } {
  const dead = new AbortController()
  let timer: NodeJS.Timeout | undefined
  const stop = (): void => clearTimeout(timer)
  const feed = (): void => {
    stop()
    timer = setTimeout(() => dead.abort(new Error('Nothing arrived for a while.')), ms)
  }
  feed()
  return { signal: signal ? AbortSignal.any([signal, dead.signal]) : dead.signal, feed, stop }
}

export interface FetchFile {
  url: string
  dest: string
  /** as published; a download that differs is thrown away */
  hash: { algorithm: 'sha1' | 'sha256'; hex: string }
  /** what it is, for messages: "the model" */
  what: string
  signal: AbortSignal
  fetch: Fetch
  /** total is 0 until it is known */
  onBytes?: (done: number, total: number) => void
}

/** Downloads one file whole and unchanged, or not at all. What has arrived stays in `dest.part`, so the next try goes on from there. */
export async function fetchFile({ url, dest, hash: wanted, what, signal, fetch, onBytes }: FetchFile): Promise<void> {
  if (await stat(dest).catch(() => null)) return
  await mkdir(dirname(dest), { recursive: true })
  const host = new URL(url).host
  const tmp = `${dest}.part`
  const hash = createHash(wanted.algorithm)
  let have = await stat(tmp).then((s) => s.size, () => 0)
  const watch = watchdog(signal)
  let res: Response
  try {
    res = await fetch(url, { signal: watch.signal, headers: have ? { range: `bytes=${have}-` } : {} })
  } catch (e) {
    watch.stop()
    if (signal.aborted) throw new CancelledError()
    throw new UserError(`Yokuyo couldn't reach ${host} to download ${what}. Check your internet connection and try again.`, String(e))
  }
  watch.stop()
  // 416: everything was there already and only the last check is missing
  if (!res.ok && !(res.status === 416 && have)) throw new UserError(`${host} didn't hand out ${what} (error ${res.status}). Try again later.`, url)
  if (res.status === 200) have = 0
  if (have) for await (const chunk of createReadStream(tmp)) hash.update(chunk as Buffer)
  const left = res.status === 416 ? 0 : Number(res.headers.get('content-length')) || 0
  const total = left ? have + left : 0
  const file = await open(tmp, have ? 'a' : 'w')
  try {
    let done = have
    let told = 0
    watch.feed()
    if (res.status !== 416) for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      watch.feed()
      if (signal.aborted) throw new CancelledError()
      await file.writeFile(chunk)
      hash.update(chunk)
      done += chunk.length
      if (Date.now() - told > 150) {
        told = Date.now()
        onBytes?.(done, total)
      }
    }
  } catch (e) {
    if (signal.aborted || isCancelled(e)) throw new CancelledError()
    if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw e
    throw new UserError(`The download of ${what} was interrupted. Try again: it goes on where it stopped.`, String(e))
  } finally {
    watch.stop()
    await file.close()
  }
  if (hash.digest('hex') !== wanted.hex) {
    await rm(tmp, { force: true })
    throw new UserError(`The download of ${what} doesn't match its published checksum, so it was thrown away. Try again.`)
  }
  await move(tmp, dest)
}
