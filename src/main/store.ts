import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { move } from './move'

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

async function replaceFile(path: string, data: string | Uint8Array, mode?: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${randomUUID().slice(0, 8)}.tmp`
  try {
    await writeFile(tmp, data, mode === undefined ? {} : { mode })
    await move(tmp, path)
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined)
    throw e
  }
}
/** mode: who may read the file, for the ones that hold a secret */
export const atomicWrite = (path: string, data: string | Uint8Array, mode?: number): Promise<void> => serial(path, () => replaceFile(path, data, mode))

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
    await move(path, `${path}.corrupt`).catch(() => undefined)
    return null
  }
}

/** A file with one line of JSON per entry: adding is cheap, and a damaged line costs only itself. */
export class JsonLines<T> {
  /** lines that make no sense to this version; they are kept when the file is written anew */
  private foreign: string[] = []
  /** the last write was cut off, so the next line has to begin a new one */
  private torn = false
  /** the file is there but can't be read: adding to it is safe, replacing it is not */
  private unread?: unknown
  constructor(private readonly path: string, private readonly parse: (raw: unknown) => T | null) {}

  async load(): Promise<T[]> {
    let text = ''
    this.unread = undefined
    try {
      text = await readFile(this.path, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error(`Could not read ${this.path}`, e)
        this.unread = e
      }
    }
    this.torn = !!text && !text.endsWith('\n')
    this.foreign = []
    return text.split('\n').flatMap((line) => {
      if (!line.trim()) return []
      let entry: T | null = null
      try {
        entry = this.parse(JSON.parse(line))
      } catch { /* kept as it is */ }
      if (entry === null) this.foreign.push(line)
      return entry === null ? [] : [entry]
    })
  }

  append(entry: T): Promise<void> {
    return serial(this.path, async () => {
      await mkdir(dirname(this.path), { recursive: true })
      // Until this has worked, half a line may be at the end.
      const before = this.torn || this.unread ? '\n' : ''
      this.torn = true
      await appendFile(this.path, `${before}${JSON.stringify(entry)}\n`)
      this.torn = false
    })
  }

  /** `entries` is asked for when it is this write's turn, so that nothing added meanwhile is lost. */
  rewrite(entries: () => T[]): Promise<void> {
    return serial(this.path, async () => {
      if (this.unread) throw this.unread
      await replaceFile(this.path, [...this.foreign, ...entries().map((e) => JSON.stringify(e))].map((l) => `${l}\n`).join(''))
      this.torn = false
    })
  }
}
