import { ListChecks, ListPlus } from 'lucide-react'
import { IconButton } from '@/components/ui'
import { sameSpot, type Spot } from '@/lib/playlist'
import { pickText } from '@/lib/wordgraph'
import { useApp } from '@/store/app'
import { useController, useStudio } from '@/studio/context'
import type { StudioController } from '@/studio/controller'
import { addSpots, removeSpot, usePlaylist, usePlaylistLines } from './store'

/** The picked words, or else the line on screen. */
function spotOf(c: StudioController): Spot | null {
  const { pick, cues, index } = c.s
  const cue = cues[index]
  if (!cue?.text.trim()) return null
  const text = pick && c.wholeLine()?.text
  if (pick && !text) return null
  return { mediaId: c.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, ...(pick && text ? { part: { range: pick, text: pickText(text, pick) } } : {}) }
}
export function toggleInList(c: StudioController) {
  const { settings, toast, fail, go } = useApp.getState()
  const spot = settings.playlist && spotOf(c)
  if (!spot) return
  const had = usePlaylist.getState().lines.some((l) => sameSpot(l, spot))
  const what = spot.part ? `“${spot.part.text}”` : 'This line'
  const done = had ? removeSpot(spot) : addSpots([spot])
  done.then(() => toast(had ? `${what} is out of the loop playlist` : `${what} is in the loop playlist`, had ? 'info' : 'good', had ? undefined : { label: 'Open the playlist', run: () => go({ name: 'playlist' }) }), fail)
}

/** Puts the line, or the picked words, into the playlist or takes them out again. */
export function AddToList({ className }: { className?: string }) {
  const c = useController()
  const on = useApp((s) => s.settings.playlist)
  const lines = usePlaylistLines()
  useStudio((s) => s.pick)
  useStudio((s) => s.index)
  useStudio((s) => s.cues)
  const spot = on ? spotOf(c) : null
  if (!spot) return null
  const inside = lines.some((l) => sameSpot(l, spot))
  return (
    <IconButton className={className} label={inside ? 'Take it out of the loop playlist' : 'Add to the loop playlist'} shortcut="addToList" pressed={inside} onClick={() => toggleInList(c)}>
      {inside ? <ListChecks size={18} /> : <ListPlus size={18} />}
    </IconButton>
  )
}
