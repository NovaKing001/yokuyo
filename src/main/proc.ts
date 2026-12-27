import { spawn, type ChildProcess } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { setPriority } from 'node:os'
import { delimiter, join } from 'node:path'
import { CancelledError } from './errors'

const live = new Set<ChildProcess>()

/** Has a program that stays open stopped together with the app. */
export function track(child: ChildProcess): void {
  live.add(child)
  child.on('close', () => live.delete(child))
}

/** Stops a process and everything it started. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => child.kill())
    return
  }
  const signal = (s: NodeJS.Signals): void => {
    try {
      process.kill(-child.pid!, s) // the child leads its own process group
    } catch {
      // already gone
    }
  }
  signal('SIGTERM')
  setTimeout(() => signal('SIGKILL'), 400).unref() // everything half-written is thrown away anyway
}

export function killAll(): void {
  for (const c of live) {
    if (process.platform !== 'win32' && c.pid !== undefined) {
      try {
        process.kill(-c.pid, 'SIGKILL')
      } catch {
        // already gone
      }
    } else killTree(c)
  }
}

export interface RunOptions {
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
  cwd?: string
  timeoutMs?: number
  /** 1 to 19: how much this program gives way to others */
  nice?: number
  onStdoutLine?: (line: string) => void
  onStderrLine?: (line: string) => void
}
export interface RunResult { code: number; stdout: string; stderr: string; timedOut: boolean }

const STDERR_KEEP = 256 * 1024

/** Runs a program with an argument array (never a shell). Rejects only if it can't start or is cancelled. */
export function run(command: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new CancelledError())
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: opts.env ?? cleanEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
    live.add(child)
    if (opts.nice && child.pid !== undefined) {
      try {
        setPriority(child.pid, opts.nice)
      } catch {
        // it runs just as well without
      }
    }
    let timedOut = false
    const onAbort = (): void => killTree(child)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          killTree(child)
        }, opts.timeoutMs)
      : undefined

    const out: string[] = []
    let err = ''
    const reader = (stream: NodeJS.ReadableStream, keep: (s: string) => void, onLine?: (l: string) => void): (() => void) => {
      let rest = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        keep(chunk)
        if (!onLine) return
        const lines = (rest + chunk).split(/\r\n|\n|\r/)
        rest = lines.pop() ?? ''
        for (const l of lines) if (l) onLine(l)
      })
      return () => {
        if (rest && onLine) onLine(rest)
      }
    }
    const endOut = reader(child.stdout!, (s) => { if (!opts.onStdoutLine) out.push(s) }, opts.onStdoutLine)
    const endErr = reader(child.stderr!, (s) => { err = (err + s).slice(-STDERR_KEEP) }, opts.onStderrLine)

    const finish = (): void => {
      live.delete(child)
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', (e) => {
      finish()
      reject(e)
    })
    child.on('close', (code) => {
      finish()
      if (opts.signal?.aborted) return reject(new CancelledError())
      endOut()
      endErr()
      resolve({ code: code ?? -1, stdout: out.join(''), stderr: err, timedOut })
    })
  })
}

/** Environment for child programs, without the variables meant for this Electron process. */
export function cleanEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (/^(ELECTRON_|NODE_OPTIONS$|CHROME_DESKTOP$)/.test(k)) delete env[k]
  return { ...env, ...extra }
}

export async function isExecutable(path: string): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export async function which(name: string): Promise<string | undefined> {
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name]
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  // Apps started from the desktop on macOS and some Linux sessions get a short PATH
  if (process.platform !== 'win32') {
    const home = process.env.HOME
    dirs.push('/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', ...(home ? [join(home, '.local/bin')] : []))
  }
  for (const d of dirs) for (const n of names) if (await isExecutable(join(d, n))) return join(d, n)
  return undefined
}
