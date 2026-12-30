import { useState } from 'react'
import { RotateCcw, X, Mic } from 'lucide-react'
import type { Job } from '@shared/types'
import { Button, IconButton, Progress } from '@/components/ui'
import { useHelpWith } from '@/help/open'
import { useApp } from '@/store/app'

export function jobText(j: Job): string {
  const pct = j.progress === undefined ? '' : ` ${Math.round(j.progress * 100)}%`
  switch (j.stage) {
    case 'queued': return 'Waiting for its turn'
    case 'installing-tools': return j.kind === 'transcribe' ? `Downloading Whisper first${pct}. This happens once.` : `Setting up the YouTube downloader first${pct}. This happens once.`
    case 'downloading': return `Downloading${pct}${j.speed ? `, ${j.speed}` : ''}${j.eta ? `, ${j.eta} left` : ''}`
    case 'preparing': if (j.kind === 'jellyfin') return `Getting the sound from Jellyfin${pct}`
      return `Preparing the sound for practice${pct}`
    case 'listening': return `Whisper is ${j.want === 'words' ? 'timing the words' : 'writing the subtitles'}${pct}`
    case 'done': return j.kind !== 'transcribe' ? 'Ready' : j.want === 'words' ? 'The words are timed' : 'Subtitles written'
    case 'cancelled': return 'Cancelled'
    case 'error': return j.error ?? 'Something went wrong. Try again.'
  }
}

function JobHelp({ error }: { error?: string }) {
  const open = useHelpWith(error)
  return open ? <Button variant="plain" onClick={open}>Help</Button> : null
}

export function Jobs({ jobs }: { jobs: Job[] }) {
  const go = useApp((s) => s.go)
  const fail = useApp((s) => s.fail)
  const watch = useApp((s) => s.settings.watchMode)
  const items = useApp((s) => s.items)
  const [all, setAll] = useState(false)
  if (!jobs.length) return null
  // After a whole folder was added, the finished ones share a row.
  const done = jobs.filter((j) => j.stage === 'done')
  const folded = done.length > 3
  const shown = folded && !all ? jobs.filter((j) => j.stage !== 'done') : jobs
  const api = window.yokuyo.jobs
  return (
    <section className="jobs" aria-label="Work in progress">
      <ul>
        {folded && (
          <li className="job job-done">
            <div className="job-text"><strong>{done.length} are ready</strong><span className="job-stage">You find them in your library.</span></div>
            <div className="job-actions">
              <Button variant="plain" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show them'}</Button>
              <IconButton label="Dismiss all that are ready" onClick={() => void Promise.all(done.map((j) => api.dismiss(j.id))).catch(fail)}><X size={17} /></IconButton>
            </div>
          </li>
        )}
        {shown.map((j) => {
          const active = !['done', 'error', 'cancelled'].includes(j.stage)
          return (
            <li key={j.id} className={`job job-${j.stage}`}>
              <div className="job-text">
                <strong lang="ja">{j.title}</strong>
                <span className="job-stage">{jobText(j)}</span>
                {j.stage === 'error' && j.errorDetail && <details><summary>Details</summary><pre>{j.errorDetail}</pre></details>}
              </div>
              {active && <Progress value={j.stage === 'queued' ? 0 : j.progress} label={`${j.title}: ${jobText(j)}`} />}
              <div className="job-actions">
                {watch && j.stage === 'done' && items.some((i) => i.id === j.mediaId && i.kind === 'video') && <Button onClick={() => go({ name: 'watch', mediaId: j.mediaId! })}>Watch</Button>}
                {j.stage === 'done' && items.some((i) => i.id === j.mediaId) && <Button variant="voice" onClick={() => go({ name: 'studio', mediaId: j.mediaId! })}><Mic size={17} aria-hidden />Practice</Button>}
                {j.stage === 'error' && <JobHelp error={j.error} />}
                {(j.stage === 'error' || j.stage === 'cancelled') && <Button onClick={() => api.retry(j.id).catch(fail)}><RotateCcw size={16} aria-hidden />Try again</Button>}
                {active
                  ? <Button variant="plain" onClick={() => api.cancel(j.id).catch(fail)}>Cancel</Button>
                  : <IconButton label="Dismiss" onClick={() => api.dismiss(j.id).catch(fail)}><X size={17} /></IconButton>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
