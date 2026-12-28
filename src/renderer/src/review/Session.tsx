import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Mic, Square } from 'lucide-react'
import type { ReviewEntry, WordRange } from '@shared/types'
import { Button, IconButton } from '@/components/ui'
import { dialogOpen, isTyping } from '@/lib/hooks'
import { inDays, LAPSE, lineOf, PASS, standings, type Due } from '@/lib/review'
import { sameRange } from '@/lib/words'
import { pickText } from '@/lib/wordgraph'
import { useApp } from '@/store/app'
import { StudioContext, useController, useStudio } from '@/studio/context'
import { StudioController } from '@/studio/controller'
import { MicControl, Volume } from '@/studio/Controls'
import { PitchStage } from '@/studio/PitchStage'
import { ResultPanel } from '@/studio/ResultPanel'
import { InLine } from './ReviewPage'

interface Answer { due: Due; score: number }

export function Session({ list, onClose }: { list: Due[]; onClose: () => void }) {
  const fail = useApp((s) => s.fail)
  const [queue, setQueue] = useState(list)
  const [at, setAt] = useState(0)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [log, setLog] = useState<ReviewEntry[]>([])
  const due: Due | undefined = queue[at]

  // The first try of the day counts; a word that went wrong comes round once more at the end.
  const answer = useCallback((d: Due, score: number) => {
    if (answers.some((a) => a.due.word.card === d.word.card)) return
    setAnswers((all) => [...all, { due: d, score }])
    if (score < LAPSE) setQueue((q) => [...q, d])
    window.yokuyo.review.save({ card: d.word.card, score }).then((e) => setLog((l) => [...l, e]), fail)
  }, [answers, fail])
  const next = useCallback(() => setAt((i) => i + 1), [])
  const drop = useCallback((d: Due) => {
    window.yokuyo.review.save({ card: d.word.card, drop: true }).catch(fail)
    setQueue((q) => q.filter((x, i) => i <= at || x.word.card !== d.word.card))
    next()
  }, [at, fail, next])

  if (!due) return <End answers={answers} log={log} onClose={onClose} />
  return <Card key={`${at}/${due.word.card}`} due={due} at={at} of={queue.length} again={answers.some((a) => a.due.word.card === due.word.card)} onAnswer={answer} onNext={next} onDrop={drop} onClose={onClose} />
}

interface CardProps { due: Due; at: number; of: number; again: boolean; onAnswer: (d: Due, score: number) => void; onNext: () => void; onDrop: (d: Due) => void; onClose: () => void }
function Card(props: CardProps) {
  const { word } = props.due
  const [c, setC] = useState<StudioController | null>(null)
  useEffect(() => {
    const made = new StudioController(word.take.mediaId, word.take.cueStart, { plain: true })
    void made.open()
    setC(made)
    return () => made.dispose()
  }, [word])
  if (!c) return <main className="review-session" aria-busy="true" />
  return <StudioContext.Provider value={c}><CardView {...props} /></StudioContext.Provider>
}

/** The words of the card in the line as it reads now; null when they are no longer there. */
function findWord(c: StudioController, { word }: Due): WordRange | null {
  const text = c.wholeLine()?.text
  if (!text) return null
  if (pickText(text, word.range) === word.surface) return word.range
  for (let from = 0; from < text.tokens.length; from++) {
    let said = ''
    for (let to = from; to < text.tokens.length && said.length < word.surface.length; to++) {
      said += text.tokens[to].surface
      if (said === word.surface) return { from, to }
    }
  }
  return null
}

function CardView({ due, at, of, again, onAnswer, onNext, onDrop, onClose }: CardProps) {
  const c = useController()
  const go = useApp((s) => s.go)
  const { word } = due
  const phase = useStudio((s) => s.phase)
  const take = useStudio((s) => s.take)
  const countIn = useStudio((s) => s.countIn)
  const loadError = useStudio((s) => s.loadError ?? s.mediaError)
  const [range, setRange] = useState<WordRange | null>(null)
  const [gone, setGone] = useState(false)
  /** the line as the subtitles have it now */
  const [line, setLine] = useState<string>()
  const [repeat] = useState(again)

  // Brings up the line, and once it has been read, the word in it.
  useEffect(() => {
    let state: 'line' | 'word' | 'done' = 'line'
    const look = () => {
      const s = c.s
      if (state === 'line') {
        if (s.cuesState === 'none' || s.cuesState === 'error') { state = 'done'; return setGone(true) }
        if (s.cuesState !== 'ready') return
        const index = lineOf(word, s.cues)
        if (index < 0) { state = 'done'; return setGone(true) }
        state = 'word'
        if (s.index !== index) return void c.select(index)
      }
      if (state === 'word' && c.wholeLine()?.text) {
        const found = findWord(c, due)
        state = 'done'
        if (!found) return setGone(true)
        setLine(c.wholeLine()?.cue.text)
        c.pickWords(found)
        setRange(found)
      }
    }
    const off = c.store.subscribe(look)
    look()
    return off
  }, [c, due, word])

  const mine = take && range && sameRange(take.part, range) ? take : null
  const done = phase === 'result' && mine && !mine.result.problem ? mine : null
  useEffect(() => { if (done) onAnswer(due, done.result.total) }, [done, due, onAnswer])

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (isTyping(e.target) || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    const el = e.target as HTMLElement
    if ((e.key === ' ' || e.key === 'Enter') && el.matches?.('button, summary') && el.matches(':focus-visible')) return
    const act: Record<string, () => void> = {
      Escape: () => (['idle', 'result'].includes(c.s.phase) && !c.s.hearing ? onClose() : c.cancel()),
      r: () => range && c.main(), ' ': () => range && c.main(),
      a: () => void c.hear('original'), s: () => void c.hear('yours'), c: () => void c.hear('corrected'), d: () => void c.hear('both'),
      n: onNext, Enter: () => done && onNext(),
    }
    const f = act[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (!f) return
    e.preventDefault()
    f()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const busy = phase === 'scoring' || (phase === 'ready' && !countIn)
  const label = phase === 'recording' ? 'Stop' : phase === 'listen' ? 'Skip to my turn' : phase === 'ready' ? (countIn ? 'Start now' : 'Get ready') : phase === 'scoring' ? 'Grading' : mine ? 'Try again' : 'Say it'
  return (
    <main className="review-session">
      <header className="round-head">
        <IconButton label="Back to the review" keys="Esc" onClick={onClose}><ArrowLeft size={20} /></IconButton>
        <h1>Word {at + 1} of {of}</h1>
        <Button variant="plain" onClick={() => go({ name: 'studio', mediaId: word.take.mediaId, at: word.take.cueStart })}>Open the line</Button>
        <Button variant="plain" tip="This word will not come back" onClick={() => onDrop(due)}>Leave this word out</Button>
      </header>
      <section className="review-card">
        <p className="review-big" lang="ja"><strong>{word.surface}</strong>{word.reading !== word.surface && <span>{word.reading}</span>}</p>
        <div>
          <p className="review-context" lang="ja"><InLine due={due} line={line} /></p>
          <p className="quiet">{repeat ? 'Once more, because it went wrong the first time.' : word.slip ? `Last time, ${word.slip}.` : 'Listen, then say it.'}</p>
        </div>
      </section>
      <section className={`studio-stage ${phase === 'result' && mine ? 'has-panel' : ''}`} aria-label="Stage">
        {gone || loadError ? (
          <div className="review-gone"><p>{loadError ?? 'This line is no longer in the subtitles, so the word can’t be played.'}</p><Button variant="solid" onClick={() => onDrop(due)}>Leave this word out</Button></div>
        ) : <PitchStage view="curve" setView={() => {}} fixed />}
        {phase === 'result' && mine && <ResultPanel take={mine} fixed />}
      </section>
      <div className="transport">
        <div className="transport-side"><Button variant="plain" keys="A" tip="Hear the original" disabled={!range} onClick={() => c.hearWords('original')}>Hear it</Button></div>
        <div className="transport-main">
          <Button variant="voice" className="main-btn" keys="R" tip={label} disabled={busy || !range} onClick={() => c.main()}>{phase === 'recording' ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{label}</Button>
          {done ? <Button variant="solid" className="next-btn" keys="N" tip="Next word" onClick={onNext}>{at + 1 < of ? 'Next word' : 'Finish'}</Button>
            : phase === 'idle' && <Button variant="plain" keys="N" tip="It stays for another time" onClick={onNext}>Skip</Button>}
        </div>
        <div className="transport-side transport-right"><Volume /><MicControl /></div>
      </div>
    </main>
  )
}

function End({ answers, log, onClose }: { answers: Answer[]; log: ReviewEntry[]; onClose: () => void }) {
  const [before, setBefore] = useState<ReviewEntry[]>([])
  useEffect(() => { window.yokuyo.review.log().then((l) => setBefore([...l]), () => {}) }, [log])
  const known = standings(before)
  const well = answers.filter((a) => a.score >= PASS).length
  return (
    <main className="page">
      <h1>Review</h1>
      <section className="round-end">
        {answers.length ? (
          <>
            <p className="round-total"><b>{well}</b> of {answers.length} went well</p>
            <ul className="review-list">
              {answers.map(({ due: { word }, score }) => {
                const s = known.get(word.card)
                return (
                  <li key={word.card}>
                    <span className="review-word" lang="ja"><strong>{word.surface}</strong>{word.reading !== word.surface && <small>{word.reading}</small>}</span>
                    <span className="review-line quiet">{!s ? '' : s.due === Infinity ? 'Learned. It only comes back when it goes wrong again.' : `Comes back ${inDays(s.due)}`}</span>
                    <span className={`review-score ${score >= PASS ? 'is-well' : ''}`}><b>{Math.round(score)}</b></span>
                  </li>
                )
              })}
            </ul>
          </>
        ) : <p>You skipped every word, so they wait for you.</p>}
        <Button variant="solid" data-autofocus onClick={onClose}>Done</Button>
      </section>
    </main>
  )
}
