import { useCallback, useEffect, useRef } from 'react'
import type { MicSession } from '@shared/types'
import { openMic } from '@/lib/mic'
import { useApp } from '@/store/app'

/** A microphone that opens when it is first needed and closes with the page; also knows how loud the room is. */
export function useMic() {
  const micId = useApp((s) => s.settings.micDeviceId)
  const mic = useRef<Promise<MicSession> | null>(null)
  const noise = useRef(-60)
  const gone = useRef(false)
  const close = useCallback(() => { void mic.current?.then((m) => m.close(), () => {}); mic.current = null }, [])
  useEffect(() => { gone.current = false; return () => { gone.current = true; close() } }, [close])
  const open = useCallback(async (): Promise<MicSession | null> => {
    if (mic.current && (await mic.current.catch(() => null))?.ended?.()) close()
    if (!mic.current) {
      const p = openMic(micId).then((m) => {
        // Follows quiet moments quickly and loud ones very slowly.
        m.onFrame((f) => { noise.current += (f.rmsDb - noise.current) * (f.rmsDb < noise.current ? 0.2 : 0.002) })
        return m
      })
      mic.current = p
      p.catch(() => { if (mic.current === p) mic.current = null })
    }
    const m = await mic.current
    return gone.current ? null : m
  }, [micId, close])
  return { open, close, noise }
}
