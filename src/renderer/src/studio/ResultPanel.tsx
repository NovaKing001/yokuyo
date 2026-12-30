import { useEffect, useRef, useState } from 'react'
import { AudioLines, Check, CircleCheck, History, Layers, Lightbulb, Mic, WandSparkles, Wrench, Volume2 } from 'lucide-react'
import type { TakeResult } from '@shared/types'
import { Button, IconButton, Popover } from '@/components/ui'
import { X } from 'lucide-react'
import { GRADE_WORD, ago, isGreat, plural } from '@/lib/format'
import { reducedMotion } from '@/lib/theme'
import { useApp } from '@/store/app'
import { LUCK, change } from '@/lib/loop'
import { WeakWords } from './PitchStage'
import { OTHER_WORDS } from '@/lib/heard'
import { AccentNote } from './AccentNote'
import { VoiceParts } from './Emulate'
import { HeardNote } from './HeardNote'
import { MissedNote } from './ByEar'
import { useController, useStudio } from './context'
import { karaokeAverage } from './controller'
import type { TakeView } from './controller'

const PROBLEM: Record<NonNullable<TakeResult['problem']>, [string, string]> = {
  'too-quiet': ['Too quiet to grade', 'Move closer to the microphone or raise its input level, then try again.'],
  'no-voice': ['No voice heard', 'Start speaking when “Speak now” appears. If the level bar below doesn’t move, choose another microphone.'],
  'no-reference': ['Nothing to compare with', 'The original has no clear pitch in this line. Try another one.'],
  'only-original': ['Only the original was recorded', 'The microphone heard the speakers, but not you. Use headphones or turn the original down, then speak along.'],
  clipped: ['The recording is distorted', 'Your microphone was overloaded. Lower its input level or move back a little.'],
}
export const PARTS = [
  ['melody', 'Melody', 'the rise and fall of your pitch'],
  ['rhythm', 'Rhythm', 'when and how long each kana is'],
  ['sound', 'Sound', 'how alike the vowels and consonants are'],
] as const

function CountUp({ to, run }: { to: number; run: number }) {
  const [v, setV] = useState(reducedMotion() ? to : 0)
  useEffect(() => {
    if (reducedMotion()) return setV(to)
    let raf = 0
    const t0 = performance.now()
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 800)
      setV(to * (1 - (1 - k) ** 3))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [to, run])
  return <span aria-hidden>{Math.round(v)}</span>
}

function AnkiButton() {
  const c = useController()
  const { anki } = useApp((s) => s.settings)
  const fail = useApp((s) => s.fail)
  const go = useApp((s) => s.go)
  const [busy, setBusy] = useState(false)
  if (!anki.enabled) return null
  const send = async (how: { last?: boolean; check?: boolean }, close: () => void) => {
    close()
    setBusy(true)
    try { await c.card(how) } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <Popover label="Send to Anki" className="btn btn-soft" button={<><Layers size={17} aria-hidden />{busy ? 'Sending' : 'Send to Anki'}</>} align="end">
      {(close) => (
        <div className="menu">
          <button type="button" disabled={!anki.deck || !anki.noteType} onClick={() => send({}, close)}>Make a new card<small>{anki.deck ? `In ${anki.deck}` : 'Choose a deck in Settings first'}</small></button>
          <button type="button" disabled={!anki.deck || !anki.noteType} onClick={() => send({ check: true }, close)}>Check it first<small>Change the sentence, sound or picture</small></button>
          <button type="button" onClick={() => send({ last: true }, close)}>Add to your last card<small>Sound and picture for a card you just mined</small></button>
          {(!anki.deck || !anki.noteType) && <button type="button" onClick={() => go({ name: 'settings', section: 'anki' })}>Open Anki settings</button>}
        </div>
      )}
    </Popover>
  )
}

/** What the loop did: the same line, recorded before and after it. */
function Compared({ before, after, rounds }: { before: TakeView; after: TakeView; rounds: number }) {
  const c = useController()
  const hearing = useStudio((s) => s.hearing)
  const weak = useStudio((s) => s.weak)
  const whole = useStudio(() => c.wholeLine())
  const [a, b] = [before.result, after.result]
  const gain = Math.round(b.total) - Math.round(a.total)
  return (
    <section className="compared" aria-label="Before and after the loop">
      <h3>{change(a.total, b.total)}<small>after {plural(rounds, 'round')}</small></h3>
      <table>
        <thead><tr><td /><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>
          <tr className={gain >= LUCK ? 'is-better' : ''}><th scope="row">Total</th><td>{Math.round(a.total)}</td><td>{Math.round(b.total)}</td></tr>
          {PARTS.map(([key, name]) => <tr key={key}><th scope="row">{name}</th><td>{Math.round(a.parts[key])}</td><td>{Math.round(b.parts[key])}</td></tr>)}
        </tbody>
      </table>
      <Button data-on={hearing === 'first'} tip="The recording from before the loop, then the one after it" onClick={() => c.hearCompare()}><History size={16} aria-hidden />Hear before and after</Button>
      {Math.abs(gain) < LUCK && <small className="quiet">A few points up or down can be chance.</small>}
      {!!weak?.spots.length && whole?.cue.id === weak.cueId && (
        <div className="weak-spots"><span>Loop what you missed most:</span><WeakWords short line={whole} spots={weak.spots} /></div>
      )}
    </section>
  )
}

export function ResultPanel({ take, fixed }: { take: TakeView; fixed?: boolean }) {
  const c = useController()
  const hearing = useStudio((s) => s.hearing)
  const fromKaraoke = useStudio((s) => take.mode === 'karaoke' && s.karaoke.size > 0)
  const heard = useStudio((s) => s.heard.get(take))
  const { result } = take
  const compare = useStudio((s) => (s.compare?.after === take ? s.compare : null))
  const saved = useStudio(() => c.firstTake(take))
  const first = compare ? null : saved
  const part = take.part && !fixed && (
    <p className="result-part">You practiced <b lang="ja">{take.cue.text.replace(/[\s、。，．]+$/, '')}</b><Button variant="plain" onClick={() => c.pickWords(null)}>Back to the whole line</Button></p>
  )
  const heading = useRef<HTMLHeadingElement>(null)
  if (result.problem) {
    const [title, help] = PROBLEM[result.problem]
    return (
      <aside className="result" aria-label="Result">
        <h2 className="result-problem">{title}</h2>
        <p>{help}</p>
        {part}
        <div className="result-listen">
          <Button data-on={hearing === 'yours'} onClick={() => c.hear('yours')} shortcut="yours" tip="Play your recording"><Mic size={16} aria-hidden />Hear yours</Button>
        </div>
      </aside>
    )
  }
  return (
    <aside className={`result ${isGreat(result.total) ? 'is-great' : ''} ${result.voice ? 'has-voice' : ''}`} aria-label="Result">
      <div className="result-top">
        <h2 ref={heading} className="result-total" aria-label={`${Math.round(result.total)} out of 100, grade ${result.grade}`}><CountUp to={result.total} run={take.createdAt} /></h2>
        <p className="result-grade"><b>{result.grade}</b>{GRADE_WORD[result.grade]}</p>
      </div>
      {compare && <Compared {...compare} />}
      {part}
      {take.byEar && !fixed ? <MissedNote take={take} /> : <HeardNote heard={heard} />}
      <AccentNote take={take} />
      {!compare && <dl className="parts">
        {PARTS.map(([key, name, meaning]) => (
          <div key={key} data-tip={`${name}: ${meaning}`}>
            <dt>{name}<small>{meaning}</small></dt>
            <dd>{Math.round(result.parts[key])}</dd>
            <span className="part-bar" aria-hidden><span style={{ width: `${result.parts[key]}%` }} /></span>
          </div>
        ))}
      </dl>}
      {result.voice && (
        <section className="voice-match" aria-label="Their voice and yours">
          <h3 data-tip="How close you are to this speaker’s voice. It counts toward the grade while you emulate them">Like their voice <span>{result.voice.score}</span></h3>
          <VoiceParts voice={result.voice} />
        </section>
      )}
      {result.notes.length > 0 && (
        <ul className="notes">
          {result.notes.map((n, i) => (
            <li key={i} className={`note-${n.severity}`}>
              {n.severity === 'good' ? <CircleCheck size={17} aria-label="Good" /> : n.severity === 'tip' ? <Lightbulb size={17} aria-label="Tip" /> : <Wrench size={17} aria-label="To fix" />}
              <span>{n.text}{!!n.moraIndexes?.length && <button type="button" className="note-hear" onClick={() => c.hearMora(n.moraIndexes![0])}>Hear it</button>}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="result-foot">
        <div className="result-listen">
          <Button data-on={hearing === 'original'} tip="Hear original" shortcut="original" onClick={() => c.hear('original')}><Volume2 size={16} aria-hidden />Original</Button>
          <Button data-on={hearing === 'yours'} tip="Hear yours" shortcut="yours" onClick={() => c.hear('yours')}><Mic size={16} aria-hidden />Yours</Button>
          <Button data-on={hearing === 'corrected'} tip={result.voice ? 'Hear your own voice with the original’s melody, at the height to aim for' : 'Hear your own voice with the original’s pitch'} shortcut="corrected" onClick={() => c.hear('corrected')}><WandSparkles size={16} aria-hidden />Corrected</Button>
          <Button tip="Hear both, back to back" shortcut="both" onClick={() => c.hear('both')}><AudioLines size={16} aria-hidden />Both</Button>
        </div>
        {first && (
          <p className="result-then">
            <span data-tip={`Recorded ${ago(first.createdAt)}`}>First take <b>{Math.round(first.total)}</b></span>
            <Button variant="plain" data-on={hearing === 'first'} tip="Your first take, then this one" onClick={() => c.hearThenNow(first, take)}><History size={16} aria-hidden />Then and now</Button>
          </p>
        )}
        <div className="result-more">
          <AnkiButton />
          {fromKaraoke && <Button variant="plain" onClick={() => c.backToSummary()}>Back to the summary</Button>}
        </div>
      </div>
    </aside>
  )
}

export function KaraokeSummary() {
  const c = useController()
  const map = useStudio((s) => s.karaoke)
  const heard = useStudio((s) => s.heard)
  const other = (v: TakeView) => { const h = heard.get(v); return h?.state === 'done' && h.same < OTHER_WORDS }
  const streak = useStudio((s) => s.tally?.best ?? 0)
  const mode = useApp((s) => s.settings.mode)
  const views = [...map.values()].sort((a, b) => a.cue.start - b.cue.start)
  const avg = karaokeAverage(views)
  const scored = views.filter((v) => !v.result.problem)
  const weakest = scored.length > 1 ? scored.reduce((a, b) => (b.result.total < a.result.total ? b : a)) : null
  const quiet = views.length - scored.length
  const why = views.some((v) => v.result.problem === 'only-original') ? 'only-original' : 'no-voice'
  const practice = async (v: TakeView) => {
    const i = c.s.cues.findIndex((q) => q.id === v.cue.id)
    if (mode !== 'shadow') await useApp.getState().set({ mode: 'shadow' })
    await c.select(i)
    c.main()
  }
  return (
    <aside className="result summary" aria-label="How it went">
      <IconButton className="result-close" label="Close the summary" onClick={() => c.closeSummary()}><X size={18} /></IconButton>
      {scored.length ? (
        <div className="result-top">
          <h2 className="result-total" aria-label={`Average ${Math.round(avg.total)}, grade ${avg.grade}`}><CountUp to={avg.total} run={views.length} /></h2>
          <p className="result-grade"><b>{avg.grade}</b>{`Average of ${plural(scored.length, 'line')}`}</p>
        </div>
      ) : <><h2 className="result-problem">{PROBLEM[why][0]}</h2><p>None of these lines could be graded. {why === 'no-voice' ? 'Check that the level bar moves when you speak.' : PROBLEM[why][1]}</p></>}
      {streak >= 3 && scored.length > 0 && <p className="summary-streak">Longest streak: <b>{streak}</b> kana on the melody</p>}
      <ul className="summary-lines">
        {views.map((v) => (
          <li key={v.cue.id}><button type="button" onClick={() => c.openTake(v.cue.id)}>
            <span lang="ja">{v.cue.text.replace(/\n/g, ' ') || 'Phrase'}</span>
            {other(v) && <small>other words?</small>}
            <b>{v.result.problem ? 'Not heard' : Math.round(v.result.total)}</b>
            {!v.result.problem && isGreat(v.result.total) && <Check size={15} aria-label="Great" />}
          </button></li>
        ))}
      </ul>
      {quiet > 0 && scored.length > 0 && <p className="quiet">{plural(quiet, 'line')} without your voice {quiet === 1 ? 'is' : 'are'} left out of the average.</p>}
      {weakest && <Button onClick={() => practice(weakest)}>Practice the weakest line</Button>}
    </aside>
  )
}
