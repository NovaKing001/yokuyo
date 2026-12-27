import { useEffect, useRef } from 'react'
import type { MicSession } from '@shared/types'

/** Level bar; writes to the DOM directly so it doesn't re-render anything 60 times a second. */
export function MicMeter({ session, onLevel }: { session: MicSession | null; onLevel?: (db: number) => void }) {
  const bar = useRef<HTMLSpanElement>(null)
  const cb = useRef(onLevel)
  cb.current = onLevel
  useEffect(() => {
    if (!session) {
      if (bar.current) bar.current.style.transform = 'scaleX(0)'
      return
    }
    let shown = 0
    return session.onFrame((f) => {
      const v = Math.min(1, Math.max(0, (f.rmsDb + 60) / 55))
      shown = v > shown ? v : shown * 0.9 + v * 0.1
      if (bar.current) {
        bar.current.style.transform = `scaleX(${shown.toFixed(3)})`
        bar.current.dataset.hot = f.rmsDb > -4 ? 'true' : 'false'
      }
      cb.current?.(f.rmsDb)
    })
  }, [session])
  return <span className="mic-meter" aria-hidden><span ref={bar} /></span>
}
