import { useEffect, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import type { MediaItem, Speaker } from '@shared/types'
import { LEAST_WORDS } from '@engine/core/accentcheck'
import { Button } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { plural } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { patternOf } from '@/lib/patterns'
import { useApp } from '@/store/app'
import { listOf, measureAccent, type SpeakerAccent } from './accent'

/** What the numbers mean, in a headline and what it rests on. */
export function accentText({ verdict, words, kansai }: Pick<SpeakerAccent, 'verdict' | 'words' | 'kansai'>): { title: string; text: string } {
  const clues = kansai.found.slice(0, 4).join('、')
  const count = plural(words, 'word')
  if (verdict === 'few') {
    return kansai.likely
      ? { title: 'Possibly Kansai', text: `They use words such as ${clues}. There is too little speech to judge their pitch: ${count} so far, and it takes ${LEAST_WORDS}.` }
      : { title: 'Not enough speech yet', text: `Only ${count} could be compared, and it takes ${LEAST_WORDS}. Add more of their recordings with Japanese subtitles.` }
  }
  if (verdict === 'tokyo') {
    return kansai.likely
      ? { title: 'Kansai words, Tokyo pitch', text: `They use words such as ${clues}, but the pitch of ${count} mostly matches the Tokyo dictionary.` }
      : { title: 'Mostly matches Tokyo', text: `The pitch of ${count} was compared with the Tokyo dictionary. You can copy this speaker and trust the pitch colours.` }
  }
  if (verdict === 'other') {
    return kansai.likely
      ? { title: 'Possibly Kansai', text: `The pitch of ${count} often differs from the Tokyo dictionary, and they use words such as ${clues}.` }
      : { title: 'Often differs from Tokyo', text: `The pitch of ${count} was compared. It could be a regional accent, but which one can’t be told from the pitch alone.` }
  }
  return kansai.likely
    ? { title: 'Possibly Kansai', text: `They use words such as ${clues}. The pitch of ${count} is neither clearly Tokyo nor clearly something else.` }
    : { title: 'Not sure', text: `The pitch of ${count} is neither clearly Tokyo nor clearly something else. Music, several voices or loose subtitle times can cause that too.` }
}

export function AccentPanel({ speaker, media }: { speaker: Speaker; media: MediaItem[] }) {
  const { go, fail } = useApp()
  const [result, setResult] = useLocal<SpeakerAccent | null>(`yokuyo.accent.${speaker.id}`, null)
  const [progress, setProgress] = useState<number | null>(null)
  const run = useRef<AbortController | null>(null)
  useEffect(() => () => run.current?.abort(), [])
  if (!media.length) return null
  const check = async () => {
    const mine = (run.current = new AbortController())
    setProgress(0)
    try {
      const found = await measureAccent(media, (f) => { if (!mine.signal.aborted) setProgress(f) }, mine.signal)
      if (!mine.signal.aborted) setResult(found)
    } catch (e) { if (!mine.signal.aborted) fail(e) } finally { if (run.current === mine) setProgress(null) }
  }
  const stop = () => { run.current?.abort(); setProgress(null) }
  const said = result && accentText(result)
  const stale = !!result && result.of !== listOf(media)
  const left = result ? media.length - result.used.length : 0
  const differs = result && (result.verdict === 'other' || (result.kansai.likely && result.verdict !== 'tokyo'))
  return (
    <div className="speaker-accent">
      <h3>Their accent</h3>
      {result && said ? (
        <>
          <p className="accent-title">{said.title}</p>
          <p>{said.text}</p>
          {!!left && !stale && <p className="quiet">{plural(left, 'recording')} left out, because {left === 1 ? 'it has' : 'they have'} no Japanese subtitles or {left === 1 ? 'is' : 'are'} over an hour long and not opened yet.</p>}
          {differs && result.strayed.length > 0 && (
            <>
              <p className="quiet">These sounded least like the dictionary. Listen for yourself:</p>
              <ul className="accent-words">
                {result.strayed.map((w) => (
                  <li key={`${w.surface}${w.reading}`}>
                    <Button onClick={() => go({ name: 'studio', mediaId: w.mediaId, at: w.start })} tip="Open this line"><Play size={14} aria-hidden /><strong lang="ja">{w.surface}</strong><span className="quiet">in Tokyo</span><PatternName id={patternOf(w.accent, [...w.reading].filter((k) => !/[ゃゅょぁぃぅぇぉャュョァィゥェォ]/.test(k)).length)} /></Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ) : <p className="quiet">Compares the words in their recordings with the Tokyo pitch dictionary, and tells you if they often differ.</p>}
      {progress !== null
        ? <div className="row"><div className="progress" role="progressbar" aria-label="Listening to their recordings" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ width: `${Math.max(3, progress * 100)}%` }} /></div><Button variant="plain" onClick={stop}>Stop</Button></div>
        : <div className="row"><Button onClick={check}>{!result ? 'Check their accent' : stale ? 'Check again with the new recordings' : 'Check again'}</Button>{result && <span className="quiet">A guess, not a verdict on how they speak.</span>}</div>}
    </div>
  )
}
