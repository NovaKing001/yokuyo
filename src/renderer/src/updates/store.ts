import { useEffect } from 'react'
import { create } from 'zustand'
import type { UpdateStatus } from '@shared/types'
import { useApp } from '@/store/app'

/** What is known about new versions, and whether the window about them is open. */
export const useUpdates = create<{ status: UpdateStatus | null; open: boolean }>(() => ({ status: null, open: false }))
const put = (status: UpdateStatus) => useUpdates.setState({ status })
const api = () => window.yokuyo.updates

export function useUpdateSync() {
  useEffect(() => {
    api().status().then(put, () => {})
    return api().onChange(put)
  }, [])
}

/** Does one thing, and shows what went wrong. True when nothing did. */
async function act(what: () => Promise<UpdateStatus | void>): Promise<boolean> {
  try {
    const s = await what()
    if (s) put(s)
    return true
  } catch (e) {
    useApp.getState().fail(e)
    return false
  }
}
export const checkNow = () => act(() => api().check())
export const skipVersion = (version: string) => act(() => api().skip(version))
export const download = () => act(() => api().install())
export const cancelDownload = () => act(() => api().cancel())
export const restart = () => act(() => api().restart())
