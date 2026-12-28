import { useEffect } from 'react'
import type { EngineApi } from '@shared/types'

/** The real engine, or the synthetic one for interface work (browser only, add ?engine=mock). */
let current: EngineApi | null = null

export async function loadEngine(): Promise<void> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('engine') === 'mock') {
    current = (await import('../dev/mockEngine')).mockEngine
    return
  }
  current = (await import('@engine')).engine
}

export const engine: EngineApi = new Proxy({} as EngineApi, {
  get(_t, key) {
    if (!current) throw new Error('The pitch engine is not loaded yet.')
    const v = current[key as keyof EngineApi] as unknown
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(current) : v
  },
})

/** Keeps the dictionary and the pitch model at hand while something on screen may need them any moment. */
export function useAwake(on = true): void {
  useEffect(() => (on ? engine.hold() : undefined), [on])
}
