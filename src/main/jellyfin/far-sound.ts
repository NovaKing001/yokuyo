import { appendFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

const PAGE = Buffer.from('OggS')
/** Opus always counts in this, whatever the sound had before. */
const RATE = 48_000
/** the longest page there can be */
const TAIL = 65_536

/** An .ogg file with Opus that is still coming in, and how far it reaches already. */
export class FarSound {
  readonly file: string
  private readonly abort = new AbortController()
  private sec = 0
  private state: 'coming' | 'here' | 'failed' = 'coming'
  private waiting = new Set<() => void>()

  constructor(private readonly dir: string, open: (signal: AbortSignal) => Promise<AsyncIterable<Uint8Array>>) {
    this.file = join(dir, 'sound.ogg')
    void this.fetch(open).then(() => { this.state = 'here' }, (e: unknown) => {
      this.state = 'failed'
      if (!this.abort.signal.aborted) console.warn('The sound could not be fetched from Jellyfin', (e as Error).message)
    }).finally(() => { this.wake(); if (this.abort.signal.aborted) void this.clear() })
  }
  private async fetch(open: (signal: AbortSignal) => Promise<AsyncIterable<Uint8Array>>): Promise<void> {
    let tail = Buffer.alloc(0)
    for await (const part of await open(this.abort.signal)) {
      if (this.abort.signal.aborted) throw new Error('left')
      await appendFile(this.file, part)
      // Each page says up to which moment it goes. Of the last one some may still be missing, so the one before it counts.
      const all = Buffer.concat([tail, part])
      const last = all.lastIndexOf(PAGE)
      const whole = last > 0 ? all.lastIndexOf(PAGE, last - 1) : -1
      if (whole >= 0) { const at = Number(all.readBigInt64LE(whole + 6)) / RATE; if (at > this.sec) this.sec = at }
      tail = all.subarray(Math.max(0, all.length - 2 * TAIL))
      this.wake()
    }
  }
  private wake(): void { for (const go of [...this.waiting]) go() }
  private clear = (): Promise<void> => rm(this.dir, { recursive: true, force: true }).catch(() => undefined)

  /** Waits until everything before this moment is there; false when that takes too long or can't be. */
  async reaches(sec: number, ms: number): Promise<boolean> {
    const known = (): boolean | undefined => (this.abort.signal.aborted || this.state === 'failed' ? false : this.state === 'here' || this.sec >= sec ? true : undefined)
    const now = known()
    if (now !== undefined) return now
    return new Promise((resolve) => {
      const end = (v: boolean): void => { clearTimeout(timer); this.waiting.delete(look); resolve(v) }
      const look = (): void => { const v = known(); if (v !== undefined) end(v) }
      const timer = setTimeout(() => end(false), ms)
      this.waiting.add(look)
    })
  }
  close(): void {
    this.abort.abort()
    this.wake()
    if (this.state !== 'coming') void this.clear()
  }
}
