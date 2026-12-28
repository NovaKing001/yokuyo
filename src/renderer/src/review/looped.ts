import { create } from 'zustand'
import type { LoopedEntry, Measure, TakeMeta } from '@shared/types'
import { loopedLines, sameLine } from '@/lib/looped'
import type { Spot } from '@/lib/playlist'

/** Takes from longer ago say little about today. */
const REACH = 60 * 86_400_000
interface LoopedState { ready: boolean; log: LoopedEntry[]; takes: TakeMeta[] }
export const useLooped = create<LoopedState>(() => ({ ready: false, log: [], takes: [] }))

export async function refreshLooped(): Promise<void> {
  const [log, takes] = await Promise.all([window.yokuyo.looped.log(), window.yokuyo.takes.list({ since: Date.now() - REACH })])
  useLooped.setState({ ready: true, log: [...log], takes })
}
export async function saveLooped(entry: Omit<LoopedEntry, 'at'>): Promise<LoopedEntry> {
  const e = await window.yokuyo.looped.save(entry)
  useLooped.setState((s) => ({ log: [...s.log, e] }))
  return e
}

/** Puts down a line that is being looped. Returns its name; null when that failed, which should not disturb the loop. */
export async function keepLooped(spot: Spot): Promise<string | null> {
  try {
    const known = loopedLines(await window.yokuyo.looped.log()).find((l) => sameLine(l.spot, spot))
    const line = known?.id ?? crypto.randomUUID()
    await saveLooped({ line, looped: spot })
    return line
  } catch (e) {
    console.error('The looped line could not be saved', e)
    return null
  }
}
/** The take right after a loop, to hold the next check against. */
export const keepGraph = (line: string, graph: Measure): Promise<unknown> =>
  saveLooped({ line, graph }).catch((e: unknown) => console.error('The take after the loop could not be saved', e))
