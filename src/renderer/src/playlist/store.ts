import { useEffect } from 'react'
import { create } from 'zustand'
import type { PlaylistLine } from '@shared/types'
import { sameSpot, type Spot } from '@/lib/playlist'
import { useApp } from '@/store/app'

export const usePlaylist = create<{ ready: boolean; lines: PlaylistLine[] }>(() => ({ ready: false, lines: [] }))

let loading: Promise<void> | null = null
const load = () => (loading ??= window.yokuyo.playlist.list().then((lines) => usePlaylist.setState({ ready: true, lines })).catch((e: unknown) => { loading = null; throw e }))
/** The lines, read from the disk the first time they are needed. */
export function usePlaylistLines(): PlaylistLine[] {
  useEffect(() => { load().catch(useApp.getState().fail) }, [])
  return usePlaylist((s) => s.lines)
}

let turn: Promise<unknown> = Promise.resolve()
/** Shows the change at once, and puts back what was there when it can't be saved. */
export function changePlaylist(change: (lines: PlaylistLine[]) => PlaylistLine[]): Promise<void> {
  const next = turn.then(async () => {
    await load()
    const before = usePlaylist.getState().lines
    const lines = change(before)
    if (lines === before) return
    usePlaylist.setState({ lines })
    try { usePlaylist.setState({ lines: await window.yokuyo.playlist.save(lines) }) } catch (e) { usePlaylist.setState({ lines: before }); throw e }
  })
  turn = next.catch(() => {})
  return next
}

export const addSpots = (spots: Spot[]) => changePlaylist((lines) => {
  const fresh = spots.filter((s) => !lines.some((l) => sameSpot(l, s)))
  return fresh.length ? [...lines, ...fresh.map(({ mediaId, cueId, cueText, cueStart, cueEnd, part }) => ({ id: crypto.randomUUID(), mediaId, cueId, cueText, cueStart, cueEnd, ...(part ? { part } : {}), addedAt: Date.now() }))] : lines
})
export const removeSpot = (spot: Spot) => changePlaylist((lines) => lines.filter((l) => !sameSpot(l, spot)))
