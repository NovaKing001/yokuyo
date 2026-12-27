import { useEffect, useRef, useState } from 'react'
import type { MoraResult } from '@shared/types'
import { Ear, Mic, Timer } from 'lucide-react'
import { Button, Progress, Segmented } from '@/components/ui'
import { onThemeChange } from '@/lib/theme'
import { useLocal } from '@/lib/hooks'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'
import { StageRenderer } from './stage'
import type { Hit } from './stage'

export function describeMora(kana: string, m: MoraResult | undefined): string {
  if (!m) return kana
  const st = m.deltaSt === undefined ? null : Math.abs(m.deltaSt).toFixed(1)
  const ms = m.deltaSec === undefined ? null : Math.round(Math.abs(m.deltaSec) * 1000)
  switch (m.verdict) {
    case 'great': return 'Matches the original'
    case 'ok': return 'Close to the original'
    case 'high': return st ? `${st} semitones too high` : 'Too high'
    case 'low': return st ? `${st} semitones too low` : 'Too low'
    case 'early': return ms ? `${ms} ms too early` : 'Too early'
    case 'late': return ms ? `${ms} ms too late` : 'Too late'
    case 'missed': return 'Not heard in your recording'
    case 'unscored': return 'Not graded: the original has no clear pitch here'
  }
}

function Status() {
  const c = useController()
  const phase = useStudio((s) => s.phase)
  useStudio((s) => s.version)
  const countIn = useStudio((s) => s.countIn)
  const hearing = useStudio((s) => s.hearing)
  const setup = useStudio((s) => s.mic.status === 'opening')
  if (phase === 'countin') return <div className="stage-count" role="status" key={countIn}>{countIn}</div>
  if (phase === 'ready' && countIn > 0) {
    return <div className="stage-status is-yours is-counting" role="status"><Mic size={20} aria-hidden />Your turn in <b key={countIn}>{countIn}</b></div>
  }
  const text = setup && phase === 'listen' ? 'Opening the microphone'
    : phase === 'listen' ? 'Listen'
      : phase === 'ready' ? 'Your turn'
        : phase === 'recording' ? (c.waitingForVoice() ? 'Speak now' : 'Recording')
          : phase === 'scoring' ? 'Comparing the two voices'
            : phase === 'finishing' ? 'Grading the last line'
              : hearing === 'original' ? 'The original' : hearing === 'yours' ? 'Your voice' : null
  if (!text) return null
  const yours = phase === 'ready' || phase === 'recording' || hearing === 'yours'
  return (
    <div className={`stage-status ${yours ? 'is-yours' : ''}`} role="status">
      {yours ? <Mic size={18} aria-hidden /> : phase === 'scoring' || phase === 'finishing' ? <Timer size={18} aria-hidden /> : <Ear size={18} aria-hidden />}{text}
    </div>
  )
}

export function PitchStage() {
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
  const cuesState = useStudio((s) => s.cuesState)
  const mode = useApp((s) => s.settings.mode)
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
      const box = wrap.current!.getBoundingClientRect()
      r.resize(box.width, box.height)
      r.draw()
      kick()
    })
    ro.observe(wrap.current!)
    const offStore = c.store.subscribe(kick)
    const offTheme = onThemeChange(() => { r.readColors(); kick() })
    const el = wrap.current!
    const pan = (dx: number) => {
      if (r.maxPan <= 1) return false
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

  const shownLine = take?.line ?? line
  const morae = shownLine?.kana ?? []
  const graded = phase === 'result' && take && !take.result.problem ? take.result.morae : null
  const picked = mora !== null ? hits.list.find((h) => h.index === mora) : undefined
  const label = shownLine
    ? `Pitch of the original voice for “${shownLine.cue.text || 'this phrase'}”${graded ? `, with your take on top. ${graded.filter((m) => m.verdict === 'great' || m.verdict === 'ok').length} of ${graded.filter((m) => m.verdict !== 'unscored').length} kana are close.` : ''}`
    : 'Pitch stage'

  return (
    <div className={`stage ${hits.canPan ? 'can-pan' : ''}`} ref={wrap}>
      <canvas ref={canvas} role="img" aria-label={label} />
      <div className="stage-kana" role="group" aria-label="Kana of this line">
        {hits.list.map((h) => (
          <button key={h.index} type="button" className="kana-hit" style={{ left: h.x, top: h.y, width: h.w, height: h.h }}
            aria-label={`${morae[h.index]}: ${graded ? describeMora('', graded[h.index]) : 'hear it'}`}
            data-tip={graded ? describeMora('', graded[h.index]) : undefined}
            onClick={() => c.hearMora(h.index)} />
        ))}
      </div>
      {picked && graded && (
        <div className="mora-note" style={{ left: Math.min(Math.max(picked.x + picked.w / 2, 120), (wrap.current?.clientWidth ?? 9999) - 120), top: picked.y + picked.h + 90 > (wrap.current?.clientHeight ?? 0) ? Math.max(6, picked.y - 50) : picked.y + picked.h + 6 }}>
          <b lang="ja">{morae[mora!]}</b>{describeMora('', graded[mora!])}
        </div>
      )}
      <Status />
      {graded && (
        <div className="stage-timing">
          <Segmented label="Timing of your curve" value={timing} onChange={(v) => c.setTiming(v)} options={[
            { value: 'aligned', label: 'Lined up', tip: 'Your curve moved so each kana sits under the original' },
            { value: 'raw', label: 'As spoken', tip: 'Your curve with your own timing' }]} />
        </div>
      )}
      {analysis.status === 'running' && (
        <div className="stage-analysis" role="status">
          <span>Reading the pitch of the original, {Math.round(analysis.fraction * 100)}%</span>
          <Progress value={analysis.fraction} label="Pitch analysis" />
        </div>
      )}
      {analysis.status === 'error' && (
        <div className="stage-message" role="alert">
          <p><strong>The pitch could not be read</strong>{analysis.error}</p>
          <Button variant="solid" onClick={() => c.analyse()}>Try again</Button>
        </div>
      )}
      {analysis.status !== 'error' && line?.settled && !line.voiced && cuesState === 'ready' && phase !== 'summary' && mode === 'shadow' && (
        <div className="stage-message"><p><strong>No voice found in this line</strong>It may be music, noise or a whisper. Try the next line, or shift the subtitles if they are out of step.</p></div>
      )}
      {cuesState === 'none' && analysis.status !== 'error' && <div className="stage-message"><p>Once the sound is cut into phrases, the melody of each one appears here.</p></div>}
      {mode === 'karaoke' && !knowsHeadphones && phase === 'idle' && cuesState === 'ready' && (
        <div className="stage-tip">
          <span>Wear headphones for this. Otherwise the microphone hears the original too, and you would be graded on it.</span>
          <Button variant="plain" onClick={() => setKnowsHeadphones(true)}>Got it</Button>
        </div>
      )}
    </div>
  )
}
