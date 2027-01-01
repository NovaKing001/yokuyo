import { rename } from 'node:fs/promises'

const BUSY = ['EPERM', 'EACCES', 'EBUSY']

/** Renames a file or folder. Windows refuses for a moment while a virus scanner or another program still reads it. */
export async function move(from: string, to: string, platform: string = process.platform, act = rename): Promise<void> {
  for (let wait = 20; ; wait *= 2) {
    try {
      return await act(from, to)
    } catch (e) {
      if (platform !== 'win32' || wait > 1500 || !BUSY.includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}
