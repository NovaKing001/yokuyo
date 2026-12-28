import type { MediaItem } from '@shared/types'
import { useApp } from '@/store/app'

/** Practice and Whisper need the sound on this computer. Resolves once something on a server has it here; at once for everything else. */
export async function fetchSound(item: MediaItem): Promise<void> {
  if (!useApp.getState().items.find((i) => i.id === item.id)?.watchOnly) return
  const { id } = await window.yokuyo.jellyfin.prepare(item.id)
  await new Promise<void>((ok, no) => {
    const check = () => {
      const job = useApp.getState().jobs.find((j) => j.id === id)
      const over = !job || ['done', 'error', 'cancelled'].includes(job.stage)
      if (!over) return
      off()
      if (job?.stage === 'done') ok()
      else no(new Error(job?.error ?? 'The sound was not fetched.'))
    }
    const off = useApp.subscribe(check)
    // The job may not have reached the page yet, so nothing is decided before its first news.
    if (useApp.getState().jobs.some((j) => j.id === id)) check()
  })
}
