import { useEffect, useRef, useState } from 'react'
import { Ear, Mic, Repeat, Timer, X } from 'lucide-react'
import { Button, IconButton, Progress, Segmented } from '@/components/ui'
import { onThemeChange } from '@/lib/theme'
import { useLocal } from '@/lib/hooks'
import { loopStatus } from '@/lib/loop'
import type { WeakSpot } from '@/lib/loop'
import { describeMora, pickText } from '@/lib/wordgraph'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'
import type { LineData } from './controller'
import { StageRenderer } from './stage'
import type { Hit } from './stage'
import { WordGraph, useYours } from './WordGraph'
import type { TakesShown } from './WordGraph'
import { PickBar, isStill, useWholeLine } from './WordPick'
import { useHidden } from './ByEar'

export type StageView = 'curve' | 'words'

function Status() {
  const c = useController()
  const phase = useStudio((s) => s.phase)
  useStudio((s) => s.version)
  const countIn = useStudio((s) => s.countIn)
  const hearing = useStudio((s) => s.hearing)
  const setup = useStudio((s) => s.mic.status === 'opening')
  const rounds = useStudio((s) => s.rounds)
  const graph = useStudio((s) => s.graph)
  const check = useStudio((s) => s.check)
  const compare = useStudio((s) => s.compare)
  const settings = useApp((s) => s.settings)
  if (phase === 'countin') return <div className="stage-count" role="status" key={countIn}>{countIn}</div>
  if (phase === 'ready' && countIn > 0) {
    return <div className="stage-status is-yours is-counting" role="status"><Mic size={20} aria-hidden />{check === 'before' ? 'Before the loop: your' : check === 'after' ? 'After the loop: your' : 'Your'} turn in <b key={countIn}>{countIn}</b></div>
  }
  if (phase === 'loop' && rounds && !setup) return <div className="stage-status is-loop"><Repeat size={18} aria-hidden />{loopStatus(c.loopSettings(), rounds)}{settings.loopRamp && <span>{rounds.rate}×</span>}{settings.loopFade && rounds.share < 1 && <span>{rounds.share ? `Original at ${Math.round(rounds.share * 100)}%` : 'On your own'}</span>}{graph && <span>{graph === 'hidden' ? 'Graph hidden' : 'This is how it went'}</span>}</div>
  const text = setup && (phase === 'listen' || phase === 'loop') ? 'Opening the microphone'
    : phase === 'listen' ? 'Listen'
      : phase === 'ready' ? 'Your turn'
        : phase === 'recording' ? (c.waitingForVoice() ? 'Speak now' : 'Recording')
          : phase === 'scoring' ? 'Comparing the two voices'
            : phase === 'finishing' ? 'Grading the last line'
              : hearing === 'original' ? 'The original' : hearing === 'yours' ? (compare ? 'After the loop' : 'Your voice') : hearing === 'corrected' ? 'Your voice, pitch corrected' : hearing === 'first' ? (compare ? 'Before the loop' : 'Your first take') : null
  if (!text) return null
  const yours = phase === 'ready' || phase === 'recording' || (hearing !== null && hearing !== 'original')
  return (
    <div className={`stage-status ${yours ? 'is-yours' : ''}`} role="status">
      {yours ? <Mic size={18} aria-hidden /> : phase === 'scoring' || phase === 'finishing' ? <Timer size={18} aria-hidden /> : <Ear size={18} aria-hidden />}{check === 'before' && 'Before the loop: '}{check === 'after' && 'After the loop: '}{check ? text.toLowerCase() : text}
    </div>
  )
}

/** After a loop: the words to loop next. */
export function WeakWords({ line, spots, short }: { line: LineData; spots: WeakSpot[]; short?: boolean }) {
  const c = useController()
  return spots.map((w) => {
    const kana = w.morae.map((i) => line.kana[i]).join('・')
    return (
      <Button key={w.range.from} variant="solid" tip={`Off in up to ${Math.round(w.share * 100)}% of the rounds: ${kana}`} onClick={() => c.loopWords(w.range)}>
        <Repeat size={15} aria-hidden />{short ? '' : 'Loop '}<span lang="ja">{pickText(line.text!, w.range)}</span>
      </Button>
    )
  })
}

function WeakSpots({ line, spots }: { line: LineData; spots: WeakSpot[] }) {
  const c = useController()
  return (
    <div className="stage-tip weak-spots" role="status">
      {spots.length ? <span>Missed most:</span> : <span>No weak spots. You matched every kana in most rounds.</span>}
      <WeakWords line={line} spots={spots} />
      <IconButton label="Close" onClick={() => c.dropWeak()}><X size={16} /></IconButton>
    </div>
  )
}

/** How the round of speaking along is going. The melody only: the full grade follows from the recording. */
function LiveScore() {
  const tally = useStudio((s) => s.tally)
  const phase = useStudio((s) => s.phase)
  if (phase !== 'karaoke' || !tally) return null
  return (
    <div className="live-score" data-tip="The melody of your kana so far. The full grade of a line follows when it is over.">
      <span>Melody <b>{Math.round(tally.score)}</b></span>
      {tally.height !== undefined && <span>Height <b>{Math.abs(tally.height) < 1.5 ? 'right' : `${Math.round(Math.abs(tally.height))} too ${tally.height > 0 ? 'high' : 'low'}`}</b></span>}
      <span className={tally.streak >= 5 ? 'is-hot' : ''}><b key={tally.streak}>{tally.streak}</b> in a row</span>
    </div>
  )
}

/** fixed: the words are chosen already, as in the review, and stay that way */
export function PitchStage({ view, setView, fixed, onSplit }: { view: StageView; setView: (v: StageView) => void; fixed?: boolean; onSplit?: () => void }) {
  const c = useController()
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const renderer = useRef<StageRenderer | null>(null)
  const [hits, setHits] = useState<{ list: Hit[]; canPan: boolean }>({ list: [], canPan: false })
  const analysis = useStudio((s) => s.analysis)
  const line = useStudio((s) => s.line)
  const take = useStudio((s) => s.take)
  const phase = useStudio((s) => s.phase)
  const mora = useStudio((s) => s.mora)
  const timing = useStudio((s) => s.timing)
  const hearing = useStudio((s) => s.hearing)
  const cuesState = useStudio((s) => s.cuesState)
  const mode = useApp((s) => s.settings.mode)
  const backing = useApp((s) => s.settings.backing)
  const whole = useWholeLine()
  const pick = useStudio((s) => s.pick)
  const weak = useStudio((s) => s.weak)
  const still = isStill(phase)
  // While you listen and speak the curve is on: it draws your voice live.
  const hidden = useHidden()
  const graph = view === 'words' && still && !hidden && !!whole?.text && whole.kana.length > 0
  const curve = useRef(!graph)
  curve.current = !graph
  const [shown, setShown] = useLocal<TakesShown>('yokuyo.takesShown', 'last')
  const saved = useYours(whole, 'all').count
  const [knowsWords, setKnowsWords] = useLocal('yokuyo.wordHint', false)
  const [knowsHeadphones, setKnowsHeadphones] = useLocal('yokuyo.headphones', false)

  useEffect(() => {
    const r = new StageRenderer(canvas.current!, c)
    renderer.current = r
    let raf = 0
    let sig = ''
    const publish = () => {
      // Buttons over the kana, only while the line is standing still.
      const still = !c.animating() || (c.s.phase === 'result' && !c.s.playing)
      const list = still ? r.hits : []
      const next = `${list.map((h) => `${h.x | 0},${h.y | 0}`).join()}|${r.maxPan > 1}`
      if (next !== sig) { sig = next; setHits({ list, canPan: r.maxPan > 1 }) }
    }
    const frame = () => {
      raf = 0
      r.draw()
      publish()
      if (c.animating()) raf = requestAnimationFrame(frame)
    }
    const kick = () => { raf ||= requestAnimationFrame(frame) }
    const ro = new ResizeObserver(() => {
      if (!wrap.current) return
      const box = wrap.current.getBoundingClientRect()
      r.resize(box.width, box.height)
      r.draw()
      kick()
    })
    ro.observe(wrap.current!)
    const offStore = c.store.subscribe(kick)
    const offTheme = onThemeChange(() => { r.readColors(); kick() })
    const el = wrap.current!
    const pan = (dx: number) => {
      if (r.maxPan <= 1 || !curve.current) return false
      r.pan = Math.min(r.maxPan, Math.max(0, r.pan + dx))
      kick()
      return true
    }
    const wheel = (e: WheelEvent) => { if (pan(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY)) e.preventDefault() }
    let drag: number | null = null
    const down = (e: PointerEvent) => { drag = e.clientX }
    const move = (e: PointerEvent) => { if (drag !== null && e.buttons) { pan(drag - e.clientX); drag = e.clientX } }
    const up = () => { drag = null }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect(); offStore(); offTheme()
      el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move); removeEventListener('pointerup', up)
    }
  }, [c])

  // Picking a word once shows the hint has done its work.
  useEffect(() => { if (pick && !knowsWords) setKnowsWords(true) }, [pick]) // eslint-disable-line react-hooks/exhaustive-deps

  const headphones = (mode !== 'shadow' || backing) && !knowsHeadphones && phase === 'idle' && cuesState === 'ready'
  const shownLine = take?.line ?? line
  const morae = shownLine?.kana ?? []
  const graded = phase === 'result' && take && !take.result.problem ? take.result.morae : null
  const picked = mora !== null ? hits.list.find((h) => h.index === mora) : undefined
  const label = shownLine
    ? `Pitch of the original voice for ${hidden ? 'the hidden line' : `“${shownLine.cue.text || 'this phrase'}”`}${graded ? `, with your take on top. ${graded.filter((m) => m.verdict === 'great' || m.verdict === 'ok').length} of ${graded.filter((m) => m.verdict !== 'unscored').length} kana are close.` : ''}`
    : 'Pitch stage'

  return (
    <div className={`stage ${hits.canPan && !graph ? 'can-pan' : ''}`} ref={wrap}>
      <canvas ref={canvas} role="img" aria-label={label} hidden={graph} />
      {graph && <WordGraph line={whole} shown={shown} />}
      {!graph && <div className="stage-kana" role="group" aria-label="Kana of this line">
        {hits.list.map((h) => (
          <button key={h.index} type="button" className="kana-hit" style={{ left: h.x, top: h.y, width: h.w, height: h.h }}
            aria-label={`${morae[h.index]}: ${graded ? describeMora('', graded[h.index]) : 'hear it'}`}
            data-tip={graded ? describeMora('', graded[h.index]) : undefined}
            onClick={() => c.hearMora(h.index)} />
        ))}
      </div>}
      {!graph && picked && graded && (
        <div className="mora-note" style={{ left: Math.min(Math.max(picked.x + picked.w / 2, 120), (wrap.current?.clientWidth ?? 9999) - 120), top: picked.y + picked.h + 90 > (wrap.current?.clientHeight ?? 0) ? Math.max(6, picked.y - 50) : picked.y + picked.h + 6 }}>
          <b lang="ja">{morae[mora!]}</b>{describeMora('', graded[mora!])}
        </div>
      )}
      <div className="stage-foot">
        <div className="stage-left">
          {weak && mode === 'loop' && phase === 'idle' && whole && weak.cueId === whole.cue.id && !hidden ? <WeakSpots line={whole} spots={weak.spots} /> : pick && still && whole && !fixed ? <PickBar line={whole} pick={pick} onSplit={onSplit} /> : <Status />}
          {weak || (pick && still) ? null : headphones ? (
            <div className="stage-tip">
              <span>Wear headphones for this. Otherwise the microphone hears the original too, and {mode === 'loop' ? 'its pitch is drawn as yours' : 'you would be graded on it'}.</span>
              <Button variant="plain" onClick={() => setKnowsHeadphones(true)}>Got it</Button>
            </div>
          ) : !knowsWords && !hearing && !hidden && phase === 'idle' && !!whole?.text && (
            <div className="stage-tip">
              <span>Click a word to hear it or practice just that part.</span>
              <Button variant="plain" onClick={() => setKnowsWords(true)}>Got it</Button>
            </div>
          )}
        </div>
        <LiveScore />
        {still && !!whole?.text && (
          <div className="stage-tools">
            {graph ? saved > 1 && (
              <Segmented label="Which of your takes" value={shown} onChange={setShown} options={[
                { value: 'last', label: take && phase === 'result' ? 'This take' : 'Last take' },
                { value: 'all', label: 'All takes', tip: `The middle of your ${saved} takes of this line` }]} />
            ) : graded && <Segmented label="Timing of your curve" value={timing} onChange={(v) => c.setTiming(v)} options={[
              { value: 'aligned', label: 'Lined up', tip: 'Your curve moved so each kana sits under the original' },
              { value: 'raw', label: 'As spoken', tip: 'Your curve with your own timing' }]} />}
            {!fixed && !hidden && <Segmented label="View" value={view} onChange={setView} options={[
              { value: 'curve', label: 'Curve', tip: 'The melody as it flows' },
              { value: 'words', label: 'By word', tip: 'The height of each kana, word by word' }]} />}
          </div>
        )}
      </div>
      {analysis.status === 'running' && (
        <div className="stage-analysis" role="status">
          <span>Reading the pitch of the original, {Math.round(analysis.fraction * 100)}%</span>
          <Progress value={analysis.fraction} label="Pitch analysis" />
        </div>
      )}
      {analysis.status === 'error' && (
        <div className="stage-message" role="alert">
          <p><strong>The pitch could not be read</strong>{analysis.error}</p>
          <Button variant="solid" onClick={() => c.analyze()}>Try again</Button>
        </div>
      )}
      {analysis.status !== 'error' && line?.settled && !line.voiced && cuesState === 'ready' && phase !== 'summary' && mode !== 'karaoke' && (
        <div className="stage-message"><p><strong>No voice found in this line</strong>It may be music, noise or a whisper. Try the next line, or shift the subtitles if they are out of step.</p></div>
      )}
      {cuesState === 'none' && analysis.status !== 'error' && <div className="stage-message"><p>Once the sound is cut into phrases, the melody of each one appears here.</p></div>}
    </div>
  )
}
