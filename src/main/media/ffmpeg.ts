import { UserError } from '../errors'
import { run } from '../proc'
import type { Probe } from './probe'
import { parseProbe } from './probe'

/** The last lines that say something, for the details box. */
export const tail = (s: string, lines = 12): string => s.trim().split(/\r?\n/).slice(-lines).join('\n')

export class Ffmpeg {
  constructor(private readonly locate: () => Promise<string>) {}

  /** -xerror is left off on purpose: a damaged frame shouldn't stop a film. */
  async exec(args: string[], opts: { signal?: AbortSignal; durationSec?: number; onProgress?: (f: number) => void } = {}): Promise<void> {
    const bin = await this.locate()
    const res = await run(bin, ['-hide_banner', '-nostdin', '-nostats', '-loglevel', 'error', '-progress', 'pipe:1', '-y', ...args], {
      signal: opts.signal,
      onStdoutLine: (line) => {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line)
        if (m && opts.durationSec && opts.onProgress) opts.onProgress(Math.min(1, Number(m[1]) / 1e6 / opts.durationSec))
      },
    })
    if (res.code !== 0) {
      if (/No space left on device/i.test(res.stderr)) throw new UserError('The disk is full. Free up some space and try again.', tail(res.stderr))
      throw new UserError("ffmpeg couldn't convert this file.", tail(res.stderr))
    }
  }

  async probe(path: string, signal?: AbortSignal): Promise<Probe> {
    const bin = await this.locate()
    // exits with 1 because there is no output; the description is on stderr
    const { stderr } = await run(bin, ['-hide_banner', '-nostdin', '-i', path], { signal, timeoutMs: 60_000 })
    const probe = parseProbe(stderr)
    if (!probe) {
      if (/No such file/i.test(stderr)) throw new UserError("That file can't be found any more.", tail(stderr))
      if (/Permission denied/i.test(stderr)) throw new UserError("Yokuyo isn't allowed to read this file. Check its permissions.", tail(stderr))
      throw new UserError("This doesn't look like a video or audio file, or it is damaged.", tail(stderr))
    }
    return probe
  }
}
