import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import type { WatchController, WatchState } from './controller'

export const WatchContext = createContext<WatchController | null>(null)
export function useWatcher(): WatchController {
  const c = useContext(WatchContext)
  if (!c) throw new Error('Watch parts need a WatchContext')
  return c
}
export function useWatch<T>(pick: (s: WatchState) => T): T {
  return useStore(useWatcher().store, pick)
}
