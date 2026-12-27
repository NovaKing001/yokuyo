import type { MicSession } from '@shared/types'
import { engine } from './engine'

export type MicProblem = 'denied' | 'missing' | 'busy' | 'failed'
export function micProblem(e: unknown): MicProblem {
  const code = (e as { code?: unknown } | null)?.code
  if (typeof code === 'string') return ({ denied: 'denied', none: 'missing', busy: 'busy' } as const)[code] ?? 'failed'
  const name = e instanceof Error ? e.name : ''
  const text = e instanceof Error ? e.message : String(e)
  if (/NotAllowed|Security|denied|permission/i.test(name + text)) return 'denied'
  if (/NotFound|Overconstrained|no (mic|input|device)/i.test(name + text)) return 'missing'
  if (/NotReadable|Abort|in use/i.test(name + text)) return 'busy'
  return 'failed'
}
export const MIC_HELP: Record<MicProblem, string> = {
  denied: 'The microphone is blocked. Allow it for Yokuyo in your system’s privacy or sound settings, then try again.',
  missing: 'No microphone found. Plug one in or choose another input, then try again.',
  busy: 'Another app is holding the microphone. Close it there, then try again.',
  failed: 'The microphone could not be opened. Check it in your system’s sound settings, then try again.',
}

/** Opens the chosen microphone, falling back to the default if that one was unplugged. */
export async function openMic(deviceId?: string): Promise<MicSession> {
  try {
    return await engine.openMic(deviceId)
  } catch (e) {
    if (deviceId && micProblem(e) === 'missing') return engine.openMic(undefined)
    throw e
  }
}
