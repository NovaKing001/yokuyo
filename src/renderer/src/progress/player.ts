import { useCallback, useEffect, useRef, useState } from 'react'
import type { TakeMeta } from '@shared/types'
import { loadTake } from '@/lib/thennow'
import { useApp } from '@/store/app'

/** Plays kept recordings one after the other, all about equally loud. `playing` is the id of the take that is heard. */
export function useTakePlayer() {
  const [playing, setPlaying] = useState<string | null>(null)
  const ctx = useRef<AudioContext | null>(null)
  const now = useRef<AudioBufferSourceNode | null>(null)
  const turn = useRef(0)
  const stop = useCallback(() => {
    turn.current++
    try { now.current?.stop() } catch { /* over already */ }
    now.current = null
    setPlaying(null)
  }, [])
  useEffect(() => () => { turn.current++; void ctx.current?.close() }, [])
  const play = useCallback(async (...takes: TakeMeta[]) => {
    stop()
    const mine = turn.current
    try {
      const audio = (ctx.current ??= new AudioContext())
      if (audio.state === 'suspended') await audio.resume()
      const loaded = await Promise.all(takes.map(loadTake))
      for (const [i, t] of loaded.entries()) {
        if (mine !== turn.current) return
        const buffer = audio.createBuffer(1, Math.max(1, t.samples.length), t.sampleRate)
        buffer.copyToChannel(new Float32Array(t.samples), 0)
        const src = audio.createBufferSource()
        const gain = audio.createGain()
        gain.gain.value = Math.min(8, 0.75 / Math.max(0.02, t.peak))
        src.buffer = buffer
        src.connect(gain).connect(audio.destination)
        now.current = src
        setPlaying(takes[i].id)
        await new Promise<void>((done) => { src.onended = () => done(); src.start(0, t.from, Math.max(0.05, t.to - t.from)) })
        if (mine === turn.current && i < loaded.length - 1) await new Promise((r) => setTimeout(r, 300))
      }
    } catch (e) { if (mine === turn.current) useApp.getState().fail(e) }
    if (mine === turn.current) setPlaying(null)
  }, [stop])
  return { playing, play, stop }
}
