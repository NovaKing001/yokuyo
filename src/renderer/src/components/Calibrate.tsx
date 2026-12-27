import { useState } from 'react'
import { engine } from '@/lib/engine'
import { MIC_HELP, micProblem } from '@/lib/mic'
import { useApp } from '@/store/app'
import { Button } from './ui'

export function Calibrate({ onBusy }: { onBusy?: (b: boolean) => void }) {
  const { settings, set } = useApp()
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'silent' | { error: string }>('idle')
  const run = async () => {
    setState('busy')
    onBusy?.(true)
    try {
      const ms = await engine.calibrateLatency(settings.micDeviceId)
      if (ms === null) setState('silent')
      else { await set({ latencyMs: Math.round(ms) }); setState('done') }
    } catch (e) { setState({ error: MIC_HELP[micProblem(e)] }) } finally { onBusy?.(false) }
  }
  return (
    <div className="calibrate">
      <div className="row">
        <Button disabled={state === 'busy'} onClick={run}>{state === 'busy' ? 'Listening for the clicks' : 'Measure the delay'}</Button>
        {state !== 'busy' && <span className="quiet">{settings.latencyMs ? `Set to ${settings.latencyMs} ms` : 'Not measured yet'}</span>}
        {settings.latencyMs !== 0 && state !== 'busy' && <Button variant="plain" onClick={() => { void set({ latencyMs: 0 }); setState('idle') }}>Reset</Button>}
      </div>
      <p className="quiet" role="status">
        {state === 'silent' ? 'The microphone did not hear the clicks. Use speakers, or hold one side of your headphones to the microphone, and turn the volume up.'
          : state === 'done' ? 'Done. Takes are now shifted by this much.'
            : typeof state === 'object' ? state.error
              : 'Plays a few clicks and times when the microphone hears them, so speaking along is graded fairly. Hold your headphones to the microphone, or use speakers for this.'}
      </p>
    </div>
  )
}
