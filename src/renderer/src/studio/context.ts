import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import type { StudioController, StudioState } from './controller'

export const StudioContext = createContext<StudioController | null>(null)
export function useController(): StudioController {
  const c = useContext(StudioContext)
  if (!c) throw new Error('Studio parts need a StudioContext')
  return c
}
export function useStudio<T>(pick: (s: StudioState) => T): T {
  return useStore(useController().store, pick)
}
