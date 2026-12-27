import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const queues = new Map<string, Promise<unknown>>()

/** Runs jobs for the same key one after another. */
export function serial<T>(key: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(job, job)
  const tail = next.catch(() => undefined)
  queues.set(key, tail)
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key)
  })
  return next
}

/** Waits for every write that is under way, so quitting loses nothing. */
export async function flushWrites(): Promise<void> {
  while (queues.size) await Promise.all(queues.values())
}

export function atomicWrite(path: string, data: string | Uint8Array): Promise<void> {
  return serial(path, async () => {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${randomUUID().slice(0, 8)}.tmp`
    try {
      await writeFile(tmp, data)
      await rename(tmp, path)
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => undefined)
      throw e
    }
  })
}

export const writeJson = (path: string, value: unknown): Promise<void> => atomicWrite(path, JSON.stringify(value))

/** null when the file is missing or unreadable; a corrupt file is set aside, never overwritten in place. */
export async function readJson<T>(path: string): Promise<T | null> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return null
  }
  try {
    return JSON.parse(text) as T
  } catch {
    console.warn(`Corrupt JSON set aside: ${path}`)
    await rename(path, `${path}.corrupt`).catch(() => undefined)
    return null
  }
}
