import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CircleHelp, Mic, Square, Volume2, X } from 'lucide-react'
import type { Recording } from '@shared/types'
import type { OnsetTarget, OnsetVerdict } from '@engine/core/onset'
import { toIpa } from '@engine/text/ipa'
import { Button } from '@/components/ui'
import { engine, useAwake } from '@/lib/engine'
import { MIC_HELP, micProblem } from '@/lib/mic'
import { HEARD, ONSET_TIP } from '@/lib/sounds'
import { recordWord } from '@/lessons/listen'
import { hush, play, playPart, playTake } from '@/lessons/sound'
import { useApp } from '@/store/app'
import type { SoundClip } from './clips'
import { useMic } from './useMic'

type Phase = 'idle' | 'original' | 'kana' | 'waiting' | 'hearing' | 'thinking' | 'yours'

/** Hear a word with the sound in it, say it, and compare; with a `target` the app also says what it heard. */
export function SayPractice({ clips, target, silent, onAnswer }: { clips: SoundClip[]; target?: OnsetTarget; /** nothing to record here */ silent?: boolean; onAnswer: (clip: string, right: boolean) => void }) {
  const fail = useApp((s) => s.fail)
  const { open, close, noise } = useMic()
  const [at, setAt] = useState(0)
  const [phase, setPhase] = useState<Phase>('idle')
  const [take, setTake] = useState<Recording | null>(null)
  const [verdict, setVerdict] = useState<OnsetVerdict | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  const clip = clips[at]
  useAwake()
  useEffect(() => () => { stop.current?.abort(); hush() }, [])

  const during = useCallback((p: Phase, sound: Promise<void>) => { setPhase(p); sound.catch(fail).finally(() => setPhase((x) => (x === p ? 'idle' : x))) }, [fail])
  const [from, to] = clip.times[clip.at]
  const pick = (i: number) => { stop.current?.abort(); setAt(i); setTake(null); setVerdict(null); setNote(null); during('original', play(clips[i])) }
  const busy = phase === 'waiting' || phase === 'hearing'

  const record = async () => {
    if (busy) return stop.current?.abort()
    if (phase === 'thinking') return
    hush()
    setNote(null)
    const cancel = (stop.current = new AbortController())
    try {
      setPhase('waiting')
      const mic = await open()
      if (!mic || cancel.signal.aborted) return setPhase('idle')
      const got = await recordWord(mic, noise.current, clip.times[clip.times.length - 1][1] - clip.times[0][0], { signal: cancel.signal, onVoice: () => setPhase('hearing') })
      if (cancel.signal.aborted && !got) return setPhase('idle')
      setPhase('thinking')
      const heard = got && target ? await engine.judgeOnset(got, clip.kana, clip.at, target) : null
      // Another word was picked while this one was being measured.
      if (stop.current !== cancel) return
      if (!got || (target && !heard)) { setNote('No voice was heard. Say the word after “Speak now” appears.'); setTake(null); setVerdict(null); return setPhase('idle') }
      setTake(got); setVerdict(heard)
      // An unclear one is neither right nor wrong.
      if (heard?.sure) onAnswer(clip.file.replace('../', ''), heard.fits)
      setPhase('idle')
      if (!target) during('yours', playTake(got))
    } catch (e) { close(); setPhase('idle'); setNote(MIC_HELP[micProblem(e)]) }
  }
  const act = useRef<Record<string, () => void>>({})
  act.current = {
    say: () => { if (!silent) void record() },
    // Nothing plays into a recording.
    hear: () => { if (!busy) during('original', play(clip)) },
    kana: () => { if (!busy) during('kana', playPart(clip, from, to)) },
    yours: () => { if (take && !busy) during('yours', playTake(take)) },
    next: () => pick((at + 1) % clips.length),
  }
  useEffect(() => {
    const names = ['say', 'hear', 'kana', 'yours', 'next']
    const run = (e: Event) => act.current[e.type.slice(7)]()
    names.forEach((n) => addEventListener(`yokuyo:${n}`, run))
    return () => names.forEach((n) => removeEventListener(`yokuyo:${n}`, run))
  }, [])

  return (
    <div className="say-practice">
      <ul className="sound-words" aria-label="Words with this sound">
        {clips.map((c, i) => (
          <li key={c.id}><button type="button" aria-current={i === at ? 'true' : undefined} onClick={() => pick(i)}>
            <strong lang="ja">{c.word}</strong><span lang="ja">{c.kana.map((k, j) => <span key={j} className={j === c.at ? 'is-sound' : ''}>{k}</span>)}</span><small>{c.meaning}</small>
          </button></li>
        ))}
      </ul>
      <div className="sound-try">
        <p className="sound-ipa ipa">[{toIpa(clip.kana)}]</p>
        <div className="row">
          <Button variant="plain" shortcut="original" data-on={phase === 'original'} onClick={() => act.current.hear()}><Volume2 size={17} aria-hidden />Hear the word</Button>
          <Button variant="plain" shortcut="kana" data-on={phase === 'kana'} onClick={() => act.current.kana()}><Volume2 size={17} aria-hidden />Only <span lang="ja">{clip.kana[clip.at]}</span></Button>
          {!silent && <Button variant="voice" className="main-btn" shortcut="main" disabled={phase === 'thinking'} onClick={() => act.current.say()}>{busy ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{phase === 'waiting' ? 'Speak now' : phase === 'hearing' ? 'Recording' : phase === 'thinking' ? 'Listening back' : take ? 'Try again' : 'Say it'}</Button>}
          {take && <Button variant="plain" shortcut="yours" data-on={phase === 'yours'} onClick={() => act.current.yours()}><Mic size={16} aria-hidden />Hear yours</Button>}
        </div>
        {!silent && (
          <div className="sound-verdict" role="status">
            {note ? <p>{note}</p> : verdict && target ? (
              <>
                <p className={`say-verdict ${!verdict.sure ? 'is-between' : verdict.fits ? 'is-right' : 'is-wrong'}`}>
                  {!verdict.sure ? <><CircleHelp size={22} aria-hidden /><span>Not clear enough to tell. Compare by ear.</span></>
                    : verdict.fits ? <><Check size={22} aria-hidden /><span>That is clearly <span lang="ja">{clip.kana[clip.at]}</span>.</span></>
                      : <><X size={22} aria-hidden /><span>That sounded more like {HEARD[verdict.heard]}.</span></>}
                </p>
                {verdict.sure && !verdict.fits && <p>{ONSET_TIP[target]?.[verdict.heard] ?? 'Look at the picture and try it slowly.'}</p>}
              </>
            ) : take ? <p>Now compare: A plays the original, S plays you.</p>
              : <p className="quiet">{target ? 'Say the word. Yokuyo tells you what the sound came across as.' : 'Yokuyo can’t judge this sound reliably, so it plays your voice back for you to compare.'}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
