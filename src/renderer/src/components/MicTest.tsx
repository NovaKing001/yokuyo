import { useEffect, useRef, useState } from 'react'
import type { MicSession } from '@shared/types'
import { MIC_HELP, micProblem, openMic } from '@/lib/mic'
import type { MicProblem } from '@/lib/mic'
import { onThemeChange } from '@/lib/theme'
import { median } from '@/lib/geometry'
import { Button } from './ui'
import { MicMeter } from './MicMeter'

/** Your voice as a line, live. The same pen the stage uses. */
export function MicTest({ deviceId, active, onHeard, onProblem }: { deviceId?: string; active: boolean; onHeard?: () => void; onProblem?: (p: MicProblem | null) => void }) {
  const [session, setSession] = useState<MicSession | null>(null)
  const [problem, setProblem] = useState<MicProblem | null>(null)
  const [attempt, setAttempt] = useState(0)
  /** what is wrong when the line stays empty for a while */
  const [quiet, setQuiet] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const heard = useRef(onHeard)
  heard.current = onHeard
  const told = useRef(onProblem)
  told.current = onProblem

  useEffect(() => {
    if (!active) return
    let live = true
    let mine: MicSession | null = null
    setProblem(null)
    openMic(deviceId).then((s) => {
      if (!live) return void s.close()
      mine = s
      setSession(s)
      told.current?.(null)
    }, (e: unknown) => {
      if (!live) return
      setProblem(micProblem(e))
      told.current?.(micProblem(e))
    })
    return () => { live = false; setSession(null); void mine?.close() }
  }, [deviceId, active, attempt])

  useEffect(() => {
    const el = canvas.current
    if (!session || !el) return
    const g = el.getContext('2d')!
    const span = 5
    const pts: { at: number; hz: number }[] = []
    let voiced = 0
    let loudest = -Infinity
    setQuiet('')
    const late = setTimeout(() => { if (voiced < 10) setQuiet(loudest < -55 ? 'Nothing is arriving from this microphone. Check that it isn’t muted, or choose another one.' : 'Sound arrives, but no voice yet. Come a little closer and hold a long “aaa”.') }, 8000)
    let css = getComputedStyle(document.documentElement)
    const offTheme = onThemeChange(() => { css = getComputedStyle(document.documentElement) })
    const off = session.onFrame((f) => {
      const ok = f.hz > 0 && f.confidence > 0.4
      pts.push({ at: performance.now() / 1000, hz: ok ? f.hz : 0 })
      loudest = Math.max(loudest, f.rmsDb)
      if (ok && ++voiced === 10) setQuiet('')
      if (voiced === 25 && ok) heard.current?.()
    })
    let raf = 0
    const draw = () => {
      const dpr = devicePixelRatio || 1
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      const now = performance.now() / 1000
      while (pts.length && pts[0].at < now - span) pts.shift()
      g.strokeStyle = css.getPropertyValue('--hair')
      g.lineWidth = 1
      for (const k of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(0, h * k); g.lineTo(w, h * k); g.stroke() }
      const hz = pts.filter((p) => p.hz > 0).map((p) => p.hz)
      const centre = hz.length ? median(hz) : 0
      g.strokeStyle = css.getPropertyValue('--voice')
      g.lineWidth = 4
      g.lineCap = g.lineJoin = 'round'
      g.beginPath()
      let pen = false
      for (const p of pts) {
        if (!p.hz) { pen = false; continue }
        const x = w - ((now - p.at) / span) * w
        const y = Math.min(h - 6, Math.max(6, h / 2 - 12 * Math.log2(p.hz / centre) * (h / 20)))
        if (pen) g.lineTo(x, y)
        else g.moveTo(x, y)
        pen = true
      }
      g.stroke()
      raf = requestAnimationFrame(draw)
    }
    draw()
    return () => { cancelAnimationFrame(raf); clearTimeout(late); off(); offTheme() }
  }, [session])

  if (problem) return <div className="mic-test mic-test-problem" role="alert"><p>{MIC_HELP[problem]}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button></div>
  return (
    <div className="mic-test">
      <canvas ref={canvas} role="img" aria-label="The pitch of your voice, live" />
      <MicMeter session={session} />
      <p className="quiet mic-quiet" role="status">{quiet}</p>
    </div>
  )
}
