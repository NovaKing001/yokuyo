import type { LivePitchFrame, MicSession, Recording } from '@shared/types'
import { isFinished } from '@/lib/words'

/** Records one word: waits for the voice and stops by itself after it. Resolves with null when nothing was said. */
export async function recordWord(session: MicSession, noiseDb: number, wordSec: number, o: { signal: AbortSignal; onVoice: () => void }): Promise<Recording | null> {
  let onset: number | null = null
  let quietSince: number | null = null
  let row = 0
  let last = performance.now()
  const ended = new Promise<void>((resolve, reject) => {
    const off = session.onFrame((f: LivePitchFrame) => {
      last = performance.now()
      if (f.t < 0) return
      const voiced = f.hz > 0 && f.confidence > 0.4 && f.rmsDb > Math.max(noiseDb + 6, -58)
      row = voiced ? row + 1 : 0
      if (onset === null) {
        if (row >= 4) { onset = f.t; o.onVoice() } else if (f.t > 6) finish()
        return
      }
      if (f.rmsDb < Math.max(noiseDb + 7, -54) && !voiced) quietSince ??= f.t
      else quietSince = null
      // っ is a silence inside the word, which the patience of isFinished allows for.
      if (isFinished({ spoken: f.t - onset, quiet: quietSince === null ? 0 : f.t - quietSince, lineSec: wordSec, longestPause: 0.2, words: true })) finish()
    })
    const watch = setInterval(() => { if (performance.now() - last > 2500) { stop(); reject(new Error('The microphone stopped sending sound. Check that it is still plugged in.')) } }, 250)
    const stop = () => { off(); clearInterval(watch) }
    const finish = () => { stop(); resolve() }
    o.signal.addEventListener('abort', finish, { once: true })
  })
  await session.startRecording({ early: true })
  try { await ended } catch (e) { await session.stopRecording().catch(() => {}); throw e }
  const take = await session.stopRecording()
  return onset === null ? null : take
}
