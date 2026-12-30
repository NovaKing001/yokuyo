import { create } from 'zustand'
import { useEffect } from 'react'
import type { JimakuAdded } from '@shared/types'
import { usePart } from '@/lib/parts'
import { shortcutName } from '@/lib/shortcuts'
import { useApp } from '@/store/app'

/** The video whose subtitles are being looked for; the window is in App, so that it stays when a menu closes. */
export const useJimaku = create<{ mediaId: string | null }>(() => ({ mediaId: null }))
export const openJimaku = (mediaId: string) => useJimaku.setState({ mediaId })
export const closeJimaku = () => useJimaku.setState({ mediaId: null })

/** Shows the video with its new subtitles, and says what to do when they don't fit. */
export function tellAdded(done: Extract<JimakuAdded, { trackId: string }>, byItself = false) {
  const { putItem, toast, route } = useApp.getState()
  putItem(done.item)
  if (!done.lang.startsWith('ja')) return toast(`Added “${done.name}”, but its lines aren’t in Japanese. You find it under Subtitles.`)
  if (done.late) return toast(`Added “${done.name}”. It goes on after the end of this video, so it may be for another episode or version.`)
  const key = route.name === 'watch' ? shortcutName('beginsHere') : ''
  toast(`${byItself ? 'Found on Jimaku' : 'Using'}: “${done.name}”.${key ? ` Are the lines early or late? Press ${key} when one begins.` : ' If the lines are early or late, change Timing under Subtitles.'}`, 'good', byItself ? { label: 'Choose another', run: () => openJimaku(done.item.id) } : undefined)
}

/** For those who want it: a video without Japanese subtitles gets them by itself when it is opened. */
export function useJimakuAuto() {
  const on = usePart('jimaku')
  const auto = useApp((s) => s.settings.jimakuAuto)
  const mediaId = useApp((s) => (s.route.name === 'watch' || s.route.name === 'studio' ? s.route.mediaId : null))
  useEffect(() => {
    if (!on || !auto || !mediaId) return
    let live = true
    window.yokuyo.jimaku.auto(mediaId).then((done) => {
      if (!done || !('item' in done)) return
      if (live) tellAdded(done, true)
      else useApp.getState().putItem(done.item)
    }, (e: unknown) => console.warn('Jimaku could not be asked', e)) // nobody asked for it just now, so nobody is bothered
    return () => { live = false }
  }, [on, auto, mediaId])
  // Switched off, or another page: the window goes too.
  useEffect(() => { if (!on || !mediaId) closeJimaku() }, [on, mediaId])
}
