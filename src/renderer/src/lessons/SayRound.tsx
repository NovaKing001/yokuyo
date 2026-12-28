import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, CircleHelp, Mic, Square, Volume2, X } from 'lucide-react'
import type { MicSession, PairMeasure, PairVerdict, Recording } from '@shared/types'
import { judgePair, paceOf } from '@engine/core/pairs'
import { Button, IconButton } from '@/components/ui'
import { engine } from '@/lib/engine'
import { dialogOpen } from '@/lib/hooks'
import { LESSON_TEXT, SOUND_NAME, extraKana, type Clip, type Lesson, type SayPair } from '@/lib/lessons'
import { MIC_HELP, micProblem, openMic } from '@/lib/mic'
import { useApp } from '@/store/app'
import { Beats } from './Beats'
import { recordWord } from './listen'
import { hush, play, playTake } from './sound'

interface Props { lesson: Lesson; pairs: SayPair[]; onAnswer: (clip: string, right: boolean) => void; onAgain: () => void; onClose: () => void }
type Side = 'short' | 'long'
interface Said { take: Recording; measure: PairMeasure; pace?: number; verdict: PairVerdict }
interface Task { pair: SayPair; side: Side }

const TIP: Record<SayPair['drill']['kind'], Record<Side, string>> = {
  long: { long: 'Hold the vowel for a full beat more. Tap a finger for each kana.', short: 'Keep the vowel to one beat, and move on at once.' },
  stop: { long: 'Stop the air for a whole beat before the next kana.', short: 'Go straight on to the next kana, without a gap.' },
  n: { long: 'Hum ん for as long as any other kana.', short: 'Go straight from the vowel to the next kana, without a hum.' },
}
const length = (c: Clip) => c.times[c.times.length - 1][1] - c.times[0][0]

export function SayRound({ lesson, pairs, onAnswer, onAgain, onClose }: Props) {
  const fail = useApp((s) => s.fail)
  const micId = useApp((s) => s.settings.micDeviceId)
  const tasks = useMemo(() => pairs.flatMap((pair): Task[] => [{ pair, side: 'short' }, { pair, side: 'long' }]), [pairs])
  const [at, setAt] = useState(0)
  const [phase, setPhase] = useState<'idle' | 'original' | 'waiting' | 'hearing' | 'thinking' | 'yours'>('idle')
  const [said, setSaid] = useState<Record<number, Said>>({})
  const [first, setFirst] = useState<Record<number, boolean>>({})
  const [note, setNote] = useState<string | null>(null)
  const mic = useRef<MicSession | null>(null)
  const noise = useRef(-60)
  const stop = useRef<AbortController | null>(null)
  const task: Task | undefined = tasks[at]
  const now = said[at]
  const clip = task && task.pair[task.side]

  useEffect(() => () => { stop.current?.abort(); hush(); void mic.current?.close() }, [])
  // Nothing plays into a recording.
  const deaf = useRef(false)
  deaf.current = phase === 'waiting' || phase === 'hearing' || phase === 'thinking'
  const hear = useCallback(async (c: Clip) => {
    if (deaf.current) return
    setPhase('original')
    return play(c).catch(fail).finally(() => setPhase((p) => (p === 'original' ? 'idle' : p)))
  }, [fail])
  useEffect(() => {
    if (!clip) return
    const t = setTimeout(() => void hear(clip), 350)
    return () => clearTimeout(t)
  }, [clip, hear])

  const record = async () => {
    if (!task || !clip) return
    if (phase === 'waiting' || phase === 'hearing') return stop.current?.abort()
    if (phase === 'thinking') return
    hush()
    setNote(null)
    const cancel = (stop.current = new AbortController())
    try {
      setPhase('waiting')
      if (mic.current?.ended?.()) { void mic.current.close(); mic.current = null }
      if (!mic.current) {
        const session = await openMic(micId)
        if (cancel.signal.aborted) {
          void session.close()
          // unless the next recording has begun already
          if (stop.current === cancel) setPhase('idle')
          return
        }
        mic.current = session
        // Follows quiet moments quickly and loud ones very slowly.
        session.onFrame((f) => { noise.current += (f.rmsDb - noise.current) * (f.rmsDb < noise.current ? 0.2 : 0.002) })
      }
      const take = await recordWord(mic.current, noise.current, length(clip), { signal: cancel.signal, onVoice: () => setPhase('hearing') })
      if (cancel.signal.aborted && !take) return setPhase('idle')
      setPhase('thinking')
      const { short, long, drill } = task.pair
      const measure = take && await engine.measurePair(take, short.kana, long.kana, drill.kind)
      if (!take || !measure) {
        setNote('No voice was heard. Say the word after “Speak now” appears.')
        return setPhase('idle')
      }
      const beats = (c: Clip) => c.times.map(([a, b]) => b - a)
      const pace = paceOf(measure, beats(short), beats(long))
      // Against the learner's own pace, so that a short word said slowly is still a short one. Earlier words of this round help to know it.
      const paces = [...Object.entries(said).flatMap(([i, s]) => (+i === at || s.pace === undefined ? [] : [s.pace])).slice(-5), ...(pace === undefined ? [] : [pace])]
      const { verdict } = judgePair(measure, drill.mid, drill.kind, paces)
      setSaid((all) => ({ ...all, [at]: { take, measure, pace, verdict } }))
      // The first clear answer counts; an unclear one is neither right nor wrong.
      if (verdict !== 'between' && first[at] === undefined) {
        const right = verdict === task.side
        setFirst((all) => ({ ...all, [at]: right }))
        onAnswer(clip.id, right)
      }
      setPhase('idle')
    } catch (e) {
      setPhase('idle')
      const had = mic.current
      // Whatever went wrong, the next try opens the microphone anew.
      void had?.close()
      mic.current = null
      if (had) fail(e)
      else setNote(MIC_HELP[micProblem(e)])
    }
  }
  const hearMine = () => {
    if (!now || deaf.current) return
    setPhase('yours')
    playTake(now.take).catch(fail).finally(() => setPhase((p) => (p === 'yours' ? 'idle' : p)))
  }
  const next = () => { stop.current?.abort(); hush(); setNote(null); setPhase('idle'); setAt(at + 1) }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (dialogOpen() || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    const el = e.target as HTMLElement
    if ((e.key === ' ' || e.key === 'Enter') && el.matches?.('button') && el.matches(':focus-visible')) return
    if (e.key === 'Escape') { if (phase === 'waiting' || phase === 'hearing') stop.current?.abort(); else onClose() } else if (!task) return
    else if (e.key === ' ' || e.key.toLowerCase() === 'r') void record()
    else if (e.key.toLowerCase() === 'a') void hear(clip!)
    else if (e.key.toLowerCase() === 's') hearMine()
    else if (e.key.toLowerCase() === 'n' || (e.key === 'Enter' && now)) next()
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const head = (
    <header className="round-head">
      <IconButton label="Back to the lessons" keys="Esc" onClick={onClose}><ArrowLeft size={20} /></IconButton>
      <h1>{LESSON_TEXT[lesson.id]?.title ?? lesson.id}</h1>
      <ol className="round-dots" aria-label={`Word ${Math.min(at + 1, tasks.length)} of ${tasks.length}`}>
        {tasks.map((_, i) => <li key={i} className={first[i] === undefined ? (i === at ? 'is-now' : '') : first[i] ? 'is-right' : 'is-wrong'} />)}
      </ol>
    </header>
  )
  if (!task || !clip) {
    const clear = Object.values(first)
    return (
      <main className="page round">
        {head}
        <section className="round-end">
          <p className="round-total"><b>{clear.filter(Boolean).length}</b> of {tasks.length} came across the first time</p>
          {clear.length < tasks.length && <p className="quiet">Words that were skipped or that could have been either are not counted as right.</p>}
          <div className="row"><Button variant="solid" data-autofocus onClick={onAgain}>Another round</Button><Button onClick={onClose}>All lessons</Button></div>
        </section>
      </main>
    )
  }

  const { short, long, drill } = task.pair
  const other = task.pair[task.side === 'short' ? 'long' : 'short']
  const extra = extraKana(short.kana, long.kana)
  const shape = now && now.verdict !== 'between' ? now.verdict : task.side
  const busy = phase === 'waiting' || phase === 'hearing'
  return (
    <main className="page round">
      {head}
      <section className="say-word">
        <p className="say-kind quiet">{SOUND_NAME[drill.kind][task.side === 'short' ? 0 : 1]}</p>
        <p className="review-big" lang="ja"><strong>{clip.word}</strong>{clip.word !== clip.kana.join('') && <span>{clip.kana.map((k, i) => <span key={i} className={task.side === 'long' && i === extra ? 'is-extra' : ''}>{k}</span>)}</span>}</p>
        <p className="quiet">{clip.meaning}. Not <span lang="ja">{other.word}{other.word !== other.kana.join('') && `（${other.kana.join('')}）`}</span>, {other.meaning}.</p>
        <div className="row">
          <Button variant="plain" keys="A" data-on={phase === 'original'} tip="Hear it again" onClick={() => hear(clip)}><Volume2 size={17} aria-hidden />Hear it</Button>
          <Button variant="voice" className="main-btn" keys="R" tip={busy ? 'Stop' : 'Say the word'} disabled={phase === 'thinking'} onClick={() => void record()}>{busy ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{phase === 'waiting' ? 'Speak now' : phase === 'hearing' ? 'Recording' : phase === 'thinking' ? 'Measuring' : now ? 'Try again' : 'Say it'}</Button>
          <Button variant={now ? 'solid' : 'plain'} keys="N" onClick={next}>{now ? (at + 1 < tasks.length ? 'Next' : 'Finish') : 'Skip'}</Button>
        </div>
      </section>
      <section className="say-answer" role="status">
        {note && <p>{note}</p>}
        {now && (
          <>
            <p className={`say-verdict is-${now.verdict === 'between' ? 'between' : now.verdict === task.side ? 'right' : 'wrong'}`}>
              {now.verdict === 'between' ? <><CircleHelp size={22} aria-hidden /><span>In between: this could be either word.</span></>
                : now.verdict === task.side ? <><Check size={22} aria-hidden /><span>That is clearly <span lang="ja">{clip.kana.join('')}</span>.</span></>
                  : <><X size={22} aria-hidden /><span>That sounded like <span lang="ja">{other.kana.join('')}</span>.</span></>}
            </p>
            {now.verdict !== task.side && <p>{TIP[drill.kind][task.side]}</p>}
            <Beats kind={drill.kind} extra={extra} rows={[
              { name: 'Original', kana: clip.kana, sec: clip.times.map(([a, b]) => b - a), long: task.side === 'long' },
              { name: 'You', kana: task.pair[shape].kana, sec: now.measure[shape], long: shape === 'long', yours: true },
            ]} />
            <div className="row"><Button variant="plain" keys="S" data-on={phase === 'yours'} onClick={hearMine}><Mic size={16} aria-hidden />Hear yours</Button><small className="quiet">Only the lengths are judged here, not the pitch.</small></div>
          </>
        )}
      </section>
    </main>
  )
}
