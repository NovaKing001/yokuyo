import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, CircleHelp, Mic, Square, Volume2, X } from 'lucide-react'
import type { Recording } from '@shared/types'
import { judgePitchPair, readMelody, type PairAccent } from '@engine/core/accent'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton } from '@/components/ui'
import { engine } from '@/lib/engine'
import { dialogOpen } from '@/lib/hooks'
import { LESSON_TEXT, clipFall, clipPattern, patternName, type Clip, type Lesson, type PitchPair } from '@/lib/lessons'
import { MIC_HELP, micProblem } from '@/lib/mic'
import { useMic } from '@/sounds/useMic'
import { useApp } from '@/store/app'
import { recordWord } from './listen'
import { hush, play, playTake } from './sound'
import { TwoMelodies } from './TwoMelodies'

interface Props { lesson: Lesson; pairs: PitchPair[]; onAnswer: (clip: string, right: boolean) => void; onAgain: () => void; onClose: () => void }
interface Said extends PairAccent { take: Recording; heights: number[] }
type Phase = 'idle' | 'original' | 'waiting' | 'hearing' | 'thinking' | 'yours'

const length = (c: Clip) => c.times[c.times.length - 1][1] - c.times[0][0]
const spelled = (c: Clip) => c.word + (c.particle ? 'が' : '')
/** The measured melody of a clip, in the same form as that of a take. */
const melodyOf = (c: Clip) => readMelody(c.curve.map((st, i) => ({ t: i * c.hop, st })), c.times.map(([start, end]) => ({ start, end })))

function tip(c: Clip): string {
  const fall = clipFall(c)
  if (!fall) return `Start low, rise to ${c.kana[1]} and don’t let your voice drop before the end.`
  if (fall === 1) return `Start high on ${c.kana[0]} and drop straight after it.`
  return `Stay up until ${c.kana[fall - 1]}, then drop.`
}

/** Say both words of a pitch pair, and see which of them came across. */
export function SayPitch({ lesson, pairs, onAnswer, onAgain, onClose }: Props) {
  const fail = useApp((s) => s.fail)
  const { open, close, noise } = useMic()
  const tasks = useMemo(() => pairs.flatMap(([a, b]) => [{ clip: a, other: b }, { clip: b, other: a }]), [pairs])
  const [at, setAt] = useState(0)
  const [phase, setPhase] = useState<Phase>('idle')
  const [said, setSaid] = useState<Record<number, Said>>({})
  const [first, setFirst] = useState<Record<number, boolean>>({})
  const [note, setNote] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  const task = tasks[at] as (typeof tasks)[number] | undefined
  const clip = task?.clip
  const now = said[at] as Said | undefined
  const busy = phase === 'waiting' || phase === 'hearing'
  // Nothing plays into a recording.
  const deaf = useRef(false)
  deaf.current = busy || phase === 'thinking'

  useEffect(() => () => { stop.current?.abort(); hush() }, [])
  const during = useCallback((p: Phase, sound: () => Promise<void>) => {
    if (deaf.current) return
    setPhase(p)
    sound().catch(fail).finally(() => setPhase((x) => (x === p ? 'idle' : x)))
  }, [fail])
  const hear = useCallback((c: Clip) => during('original', () => play(c)), [during])
  useEffect(() => {
    if (!clip) return
    const t = setTimeout(() => hear(clip), 350)
    return () => clearTimeout(t)
  }, [clip, hear])

  const record = async () => {
    if (!task) return
    if (busy) return stop.current?.abort()
    if (phase === 'thinking') return
    hush()
    setNote(null)
    const cancel = (stop.current = new AbortController())
    const mine = () => stop.current === cancel
    try {
      setPhase('waiting')
      const mic = await open()
      if (!mic || cancel.signal.aborted) { if (mine()) setPhase('idle'); return }
      const take = await recordWord(mic, noise.current, length(task.clip), { signal: cancel.signal, onVoice: () => { if (mine()) setPhase('hearing') } })
      if (!mine()) return
      if (cancel.signal.aborted && !take) return setPhase('idle')
      setPhase('thinking')
      const melody = take && await engine.measureMelody(take, task.clip.kana)
      // The next word was asked for while this one was being measured.
      if (!mine()) return
      setPhase('idle')
      if (!take || !melody) return setNote('No voice was heard. Say the word after “Speak now” appears.')
      if (!melody.fits) return setNote(`That didn’t sound like ${task.clip.kana.join('')}. Say it once more, a little more clearly.`)
      const falls: [number, number] = [clipFall(task.clip), clipFall(task.other)]
      const answer = judgePitchPair(melody.heights, falls)
      setSaid((all) => ({ ...all, [at]: { take, heights: melody.heights, ...answer } }))
      // The first clear answer counts; an unclear one is neither right nor wrong.
      if (answer.heard !== undefined && first[at] === undefined) {
        const right = answer.heard === falls[0]
        setFirst((all) => ({ ...all, [at]: right }))
        onAnswer(task.clip.id, right)
      }
    } catch (e) {
      close()
      if (!mine()) return
      setPhase('idle')
      setNote(MIC_HELP[micProblem(e)])
    }
  }
  const hearMine = () => { if (now) during('yours', () => playTake(now.take)) }
  const next = () => { stop.current?.abort(); stop.current = null; hush(); setNote(null); setPhase('idle'); setAt(at + 1) }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (dialogOpen() || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    const el = e.target as HTMLElement
    if ((e.key === ' ' || e.key === 'Enter') && el.matches?.('button') && el.matches(':focus-visible')) return
    const key = e.key.toLowerCase()
    if (key === 'escape') { if (busy) stop.current?.abort(); else onClose() } else if (!clip) return
    else if (key === ' ' || key === 'r') void record()
    else if (key === 'a') hear(clip)
    else if (key === 's') hearMine()
    else if (key === 'n' || (key === 'enter' && now)) next()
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

  const { other } = task
  const right = now?.heard === clipFall(clip)
  const kana = clip.kana.join('')
  const original = now && melodyOf(clip)
  return (
    <main className="page round">
      {head}
      <section className="say-word">
        <p className="review-big" lang="ja"><strong>{spelled(clip)}</strong>{spelled(clip) !== kana && <span>{kana}</span>}</p>
        <p className="say-melody"><PatternName id={clipPattern(clip)} />{patternName(clip.accent, clip.kana, clip.particle)}</p>
        <p className="quiet">{clip.meaning}. Not <span lang="ja">{spelled(other)}</span>, {other.meaning}.</p>
        <div className="row">
          <Button variant="plain" keys="A" data-on={phase === 'original'} tip="Hear it again" onClick={() => hear(clip)}><Volume2 size={17} aria-hidden />Hear it</Button>
          <Button variant="voice" className="main-btn" keys="R" tip={busy ? 'Stop' : 'Say the word'} disabled={phase === 'thinking'} onClick={() => void record()}>{busy ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{phase === 'waiting' ? 'Speak now' : phase === 'hearing' ? 'Recording' : phase === 'thinking' ? 'Measuring' : now ? 'Try again' : 'Say it'}</Button>
          <Button variant={now ? 'solid' : 'plain'} keys="N" onClick={next}>{now ? (at + 1 < tasks.length ? 'Next' : 'Finish') : 'Skip'}</Button>
        </div>
      </section>
      <section className="say-answer" role="status">
        {note && <p>{note}</p>}
        {now && !note && (
          <>
            <p className={`say-verdict is-${now.heard === undefined ? 'between' : right ? 'right' : 'wrong'}`}>
              {now.heard === undefined ? <><CircleHelp size={22} aria-hidden /><span>This could be either word.</span></>
                : right ? <><Check size={22} aria-hidden /><span>That is clearly <span lang="ja">{spelled(clip)}</span>.</span></>
                  : <><X size={22} aria-hidden /><span>{now.other ? <>Your voice {now.heard ? <>dropped after <span lang="ja">{clip.kana[now.heard - 1]}</span></> : 'never dropped'}, which is neither word.</> : <>That sounded like <span lang="ja">{spelled(other)}</span>, {other.meaning}.</>}</span></>}
            </p>
            {!right && <p>{tip(clip)}{now.heard === undefined && clipFall(clip) ? ' Make the drop bigger than feels natural.' : ''}</p>}
            {original && <TwoMelodies kana={clip.kana} original={original} yours={now.heights} id={clipPattern(clip)} />}
            <div className="row"><Button variant="plain" keys="S" data-on={phase === 'yours'} onClick={hearMine}><Mic size={16} aria-hidden />Hear yours</Button><small className="quiet">Only the pitch is judged here, and how high your voice is doesn’t matter.</small></div>
          </>
        )}
      </section>
    </main>
  )
}
