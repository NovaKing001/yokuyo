import { readFile } from 'node:fs/promises'
import { arch, release, type, version as osVersion } from 'node:os'
import type { AboutApp } from '@shared/types'

/** The name of the system as it gives it itself: PRETTY_NAME="Arch Linux" */
export const systemName = (osRelease: string): string | undefined => /^PRETTY_NAME=(["']?)(.+)\1$/m.exec(osRelease)?.[2]

export async function about(version: string): Promise<AboutApp> {
  const { env, platform } = process
  const name = platform === 'win32' ? osVersion() : platform === 'darwin' ? `macOS ${process.getSystemVersion()}` : platform === 'linux' ? systemName(await readFile('/etc/os-release', 'utf8').catch(() => '')) : undefined
  const desktop = [env.XDG_CURRENT_DESKTOP, env.XDG_SESSION_TYPE].filter(Boolean).join(', ')
  return { version, system: name ?? type(), kernel: `${type()} ${release()} ${arch()}`, ...(desktop ? { desktop } : {}) }
}
