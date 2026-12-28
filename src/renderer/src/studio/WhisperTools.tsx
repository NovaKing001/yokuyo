import { AudioWaveform, PenLine } from 'lucide-react'
import type { Job } from '@shared/types'
import { Button, Progress } from '@/components/ui'
import { PhraseSwitch } from '@/settings/Whisper'
import { jobText } from '@/library/Jobs'
import { slowNote } from '@/lib/whisper'
import { useShortcutName } from '@/lib/shortcuts'
import { useApp } from '@/store/app'
import { useStudio } from './context'
import { pickTrack } from './controller'

const over = (j: Job) => ['done', 'error', 'cancelled'].includes(j.stage)

/** What Whisper is doing for this item, or what went wrong with it last. */
function useWork() {
  const id = useStudio((s) => s.item?.id)
  const jobs = useApp((s) => s.jobs)
  const mine = jobs.filter((j) => j.kind === 'transcribe' && j.mediaId === id)
  return { running: mine.find((j) => !over(j)), failed: mine.filter((j) => j.stage === 'error').at(-1) }
}

function Working({ job, note }: { job: Job; note?: string }) {
  const fail = useApp((s) => s.fail)
  return (
    <div className="whisper-work">
      <p role="status">{jobText(job)}</p>
      <Progress value={job.stage === 'queued' ? 0 : job.progress} label={jobText(job)} />
      {note && <p className="quiet">{note}</p>}
      <Button variant="plain" onClick={() => window.yokuyo.jobs.cancel(job.id).catch(fail)}>Stop</Button>
    </div>
  )
}
function Failed({ job }: { job: Job }) {
  return <p className="is-error" role="alert">{job.error}</p>
}

function SetUp({ onLeave }: { onLeave?: () => void }) {
  const go = useApp((s) => s.go)
  return <Button onClick={() => { onLeave?.(); go({ name: 'settings', section: 'whisper' }) }}><PenLine size={17} aria-hidden />Set up Whisper</Button>
}

/** The one button for an item without subtitles. */
export function WhisperWrite() {
  const item = useStudio((s) => s.item)!
  const { whisper, fail } = useApp()
  const { running, failed } = useWork()
  if (!whisper) return null
  if (running) return <Working job={running} note={slowNote(whisper)} />
  if (!whisper.active) return <SetUp />
  return (
    <>
      <Button variant="solid" onClick={() => window.yokuyo.whisper.transcribe(item.id, 'subtitles').catch(fail)}><PenLine size={17} aria-hidden />Write subtitles with Whisper</Button>
      {slowNote(whisper) && <p className="quiet">{slowNote(whisper)}</p>}
      {failed && <Failed job={failed} />}
    </>
  )
}

/** In the subtitles dialog: more subtitles, and times for the words of the ones there are. */
export function WhisperTools({ onLeave }: { onLeave: () => void }) {
  const editKey = useShortcutName('edit')
  const item = useStudio((s) => s.item)!
  const cues = useStudio((s) => s.cues)
  const { whisper, fail } = useApp()
  const { running, failed } = useWork()
  const track = pickTrack(item)
  if (!whisper) return null
  const untimed = !!track && track.origin !== 'voice' && !track.timed && track.lang.startsWith('ja') && cues.some((c) => c.text) && !cues.some((c) => c.words?.length)
  return (
    <div className="whisper-tools">
      <h3>Whisper</h3>
      {running ? <Working job={running} note={`${slowNote(whisper)} You can go on practicing meanwhile.`.trim()} /> : !whisper.active ? (
        <>
          <p className="quiet">Listens to the Japanese and writes the subtitles for you. It runs on this computer and needs a one-time download.</p>
          <div className="row"><SetUp onLeave={onLeave} /></div>
        </>
      ) : (
        <>
          <div className="row">
            <Button onClick={() => window.yokuyo.whisper.transcribe(item.id, 'subtitles').catch(fail)}><PenLine size={17} aria-hidden />Write Japanese subtitles</Button>
            {untimed && <Button onClick={() => window.yokuyo.whisper.transcribe(item.id, 'words', track.id).catch(fail)}><AudioWaveform size={17} aria-hidden />Time each word</Button>}
          </div>
          <PhraseSwitch />
          <p className="quiet">{untimed ? 'Timing the words helps Yokuyo find each word when you click or practice one, mostly over music. The text stays as it is.' : `Whisper makes mistakes, mostly with names and over music. ${editKey ? `Press ${editKey} on a line` : 'Edit a line'} to correct it.`}</p>
          {slowNote(whisper) && <p className="quiet">{slowNote(whisper)}</p>}
          {failed && <Failed job={failed} />}
        </>
      )}
    </div>
  )
}
