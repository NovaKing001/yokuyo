import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Mic, Square } from 'lucide-react'
import type { LineText, Measure, WordRange } from '@shared/types'
import { Button, IconButton } from '@/components/ui'
import { useFurigana } from '@/known/furigana'
import { useAwake } from '@/lib/engine'
import { partMorae } from '@/lib/kana'
import { lineNow, loopedLines, measureOf, wordsNow, type LoopedLine } from '@/lib/looped'
import { inDays, PASS } from '@/lib/review'
import { useShortcuts } from '@/lib/shortcuts'
import { inRange } from '@/lib/wordgraph'
import { SpotText } from '@/playlist/PlaylistPage'
import { useApp } from '@/store/app'
import { StudioContext, useController, useStudio } from '@/studio/context'
import { StudioController } from '@/studio/controller'
import { MicControl, Volume } from '@/studio/Controls'
import { PitchStage } from '@/studio/PitchStage'
import { ResultPanel } from '@/studio/ResultPanel'
import { ColdScore } from './LoopedLines'
import { saveLooped, useLooped } from './looped'

type Cold = Measure & { at: number }

/** Each line once, from memory. */
export function ColdSession({ list, onClose }: { list: LoopedLine[]; onClose: () => void }) {
  useAwake()
  const fail = useApp((s) => s.fail)
  const [at, setAt] = useState(0)
  const [answers, setAnswers] = useState<Map<string, Cold>>(new Map())
  const line: LoopedLine | undefined = list[at]
  const next = useCallback(() => setAt((i) => i + 1), [])
  // Only the first take counts. By the second one the melody has been seen and heard.
  const answer = useCallback((l: LoopedLine, cold: Measure) => {
    if (answers.has(l.id)) return
    setAnswers((all) => new Map(all).set(l.id, { ...cold, at: Date.now() }))
    saveLooped({ line: l.id, cold }).catch(fail)
  }, [answers, fail])
  const drop = useCallback((l: LoopedLine) => {
    saveLooped({ line: l.id, drop: true }).catch(fail)
    next()
  }, [fail, next])

  if (!line) return <End list={list} answers={answers} onClose={onClose} />
  return <Check key={`${at}/${line.id}`} line={line} at={at} of={list.length} cold={answers.get(line.id)} onAnswer={answer} onNext={next} onDrop={drop} onClose={onClose} />
}

interface CheckProps { line: LoopedLine; at: number; of: number; cold?: Cold; onAnswer: (l: LoopedLine, cold: Measure) => void; onNext: () => void; onDrop: (l: LoopedLine) => void; onClose: () => void }
function Check(props: CheckProps) {
  const { mediaId, cueStart } = props.line.spot
  const [c, setC] = useState<StudioController | null>(null)
  useEffect(() => {
    const made = new StudioController(mediaId, cueStart, { plain: true, cold: true })
    void made.open()
    setC(made)
    return () => made.dispose()
  }, [mediaId, cueStart])
  if (!c) return <main className="review-session" aria-busy="true" />
  return <StudioContext.Provider value={c}><CheckView {...props} /></StudioContext.Provider>
}

/** Text and readings only: the marks of the dictionary would tell how it goes. */
function Plain({ text, range }: { text: LineText; range?: WordRange }) {
  const furigana = useFurigana(text)
  return text.tokens.map((t, i) => {
    const said = !range || inRange(range, i)
    const word = t.moraCount ? partMorae(t).map(({ part }, k) => <ruby key={k}>{part.text}{furigana[i] && <rt>{part.ruby}</rt>}</ruby>) : t.surface
    return <span key={i} className={said ? '' : 'is-around'}>{word}</span>
  })
}

function CheckView({ line, at, of, cold, onAnswer, onNext, onDrop, onClose }: CheckProps) {
  const c = useController()
  const go = useApp((s) => s.go)
  const takes = useLooped((s) => s.takes)
  const rate = useApp((s) => s.settings.playbackRate)
  const { spot } = line
  const phase = useStudio((s) => s.phase)
  const take = useStudio((s) => s.take)
  const countIn = useStudio((s) => s.countIn)
  useStudio((s) => s.version)
  const loadError = useStudio((s) => s.loadError ?? s.mediaError)
  const [found, setFound] = useState<{ text: LineText; range?: WordRange } | null>(null)
  const [gone, setGone] = useState(false)

  // Brings up the line. Its text has to be the same as in the loop, or something else would be graded.
  useEffect(() => {
    let state: 'line' | 'text' | 'done' = 'line'
    const stop = () => { state = 'done'; setGone(true) }
    const look = () => {
      const s = c.s
      if (state === 'line') {
        if (s.cuesState === 'none' || s.cuesState === 'error') return stop()
        if (s.cuesState !== 'ready') return
        const index = lineNow(spot, s.cues)
        if (index < 0) return stop()
        state = 'text'
        if (s.index !== index) return void c.select(index)
      }
      const text = state === 'text' && c.wholeLine()?.text
      if (!text) return
      const range = spot.part ? wordsNow(text, spot.part) : undefined
      if (range === null) return stop()
      state = 'done'
      if (range) c.pickWords(range)
      setFound({ text, range })
    }
    const off = c.store.subscribe(look)
    look()
    return off
  }, [c, spot])

  const done = phase === 'result' && take && !take.result.problem ? take : null
  const problem = phase === 'result' && take?.result.problem ? take : null
  useEffect(() => {
    const measure = done && measureOf(done)
    if (measure) onAnswer(line, measure)
  }, [done, line, onAnswer])

  const say = () => { if (found) c.main() }
  // The original stays silent until the line has been said.
  const hear = (what: 'original' | 'yours' | 'corrected' | 'both') => () => (done || (problem && what === 'yours') ? void c.hear(what) : false)
  useShortcuts('review', {
    stop: () => (['idle', 'result'].includes(c.s.phase) && !c.s.hearing ? onClose() : c.cancel()),
    main: say, play: say, next: onNext, goOn: () => (done ? onNext() : false),
    original: hear('original'), yours: hear('yours'), corrected: hear('corrected'), both: hear('both'),
  })

  const busy = phase === 'scoring' || (phase === 'ready' && !countIn)
  const label = phase === 'recording' ? 'Stop' : phase === 'ready' ? (countIn ? 'Start now' : 'Get ready') : phase === 'scoring' ? 'Grading' : take ? 'Try again' : 'Say it'
  const words = found ? <Plain {...found} /> : <SpotText spot={spot} />
  const length = (spot.part?.text ?? spot.cueText).length
  const text = <p className={`cold-text ${length > 44 ? 'is-long' : length > 24 ? 'is-medium' : ''}`} lang="ja">{words}</p>
  const status = phase === 'ready' && countIn ? <>Your turn in <b>{countIn}</b></>
    : phase === 'recording' ? (c.waitingForVoice() ? 'Speak now' : 'Recording')
      : phase === 'scoring' ? 'Comparing with the original'
        : phase === 'ready' ? 'Your turn'
          : cold ? 'Only your first try counts. This one is for practice.' : `Say it the way you remember it${rate === 1 ? '' : `, at ${rate}× speed`}. The original and the graph come after.`
  return (
    <main className="review-session">
      <header className="round-head">
        <IconButton label="Back to the review" shortcut="stop" onClick={onClose}><ArrowLeft size={20} /></IconButton>
        <h1>Line {at + 1} of {of}</h1>
        {(cold || gone) && <Button variant="plain" onClick={() => go({ name: 'studio', mediaId: spot.mediaId, at: spot.cueStart })}>Open the line</Button>}
        <Button variant="plain" tip="It comes back only if you loop it again" onClick={() => onDrop(line)}>Don’t ask me this line</Button>
      </header>
      {done ? <section className="review-card cold-card">{text}{cold && <div><ColdScore line={line} cold={cold} takes={takes} />{done.createdAt > cold.at && <p className="quiet cold-first">From your first try, the one that counts.</p>}</div>}</section> : <div className="cold-top" />}
      <section className={`studio-stage ${done || problem ? 'has-panel' : ''}`} aria-label="Stage">
        {gone || loadError ? (
          <div className="review-gone">
            <p className="cold-text is-medium" lang="ja"><SpotText spot={spot} /></p>
            <p>{loadError ?? 'This line has changed or is gone since you looped it, so it can’t be checked. Loop it again as it is now, and it comes up here.'}</p>
            {!loadError && <Button variant="solid" onClick={() => onDrop(line)}>Take it out</Button>}
          </div>
        ) : done ? <PitchStage view="curve" setView={() => {}} fixed /> : (
          <div className={`cold-face ${phase === 'recording' || phase === 'ready' ? 'is-yours' : ''}`}>{text}<p className="cold-status" role="status">{status}</p></div>
        )}
        {(done ?? problem) && <ResultPanel take={(done ?? problem)!} fixed />}
      </section>
      <div className="transport">
        <div className="transport-side" />
        <div className="transport-main">
          <Button variant="voice" className="main-btn" shortcut="main" tip={label} disabled={busy || !found || !!loadError} onClick={say}>{phase === 'recording' ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{label}</Button>
          {done || cold ? <Button variant="solid" className="next-btn" shortcut="next" tip="Next line" onClick={onNext}>{at + 1 < of ? 'Next line' : 'Finish'}</Button>
            : (phase === 'idle' || problem) && <Button variant="plain" shortcut="next" tip="It stays for another time" onClick={onNext}>Skip</Button>}
        </div>
        <div className="transport-side transport-right"><Volume /><MicControl /></div>
      </div>
    </main>
  )
}

function End({ list, answers, onClose }: { list: LoopedLine[]; answers: Map<string, Cold>; onClose: () => void }) {
  useShortcuts('review', { stop: onClose })
  const { log, takes } = useLooped()
  const now = new Map(loopedLines(log).map((l) => [l.id, l]))
  const said = list.filter((l) => answers.has(l.id))
  const well = said.filter((l) => answers.get(l.id)!.score >= PASS).length
  return (
    <main className="page">
      <h1>Lines you looped</h1>
      <section className="round-end">
        {said.length ? (
          <>
            <p className="round-total"><b>{well}</b> of {said.length} stayed</p>
            <ul className="cold-list">
              {said.map((l) => {
                const due = now.get(l.id)?.due
                return (
                  <li key={l.id}>
                    <span className="cold-line"><span lang="ja"><SpotText spot={l.spot} /></span><small className="quiet">{due === undefined || now.get(l.id)?.dropped ? '' : due === Infinity ? 'Stayed for good. It won’t come up again unless you loop it.' : `Comes up ${inDays(due)}`}</small></span>
                    <ColdScore line={l} cold={answers.get(l.id)} takes={takes} />
                  </li>
                )
              })}
            </ul>
          </>
        ) : <p>You skipped every line, so they wait for you.</p>}
        <Button variant="solid" data-autofocus onClick={onClose}>Done</Button>
      </section>
    </main>
  )
}
