import { useEffect, useState } from 'react'
import { Headphones, Link2, Play } from 'lucide-react'
import { Button, Select } from '@/components/ui'
import { Calibrate } from '@/components/Calibrate'
import { Logo } from '@/components/Logo'
import { MicTest } from '@/components/MicTest'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'

export function Onboarding() {
  const { settings, set, go, items } = useApp()
  const [step, setStep] = useState(0)
  const [heard, setHeard] = useState(false)
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([])
  const refresh = () => engine.listMics().then(setMics, () => {})
  useEffect(() => { void refresh() }, [])
  const sample = items.find((i) => i.source.type === 'sample')
  const finish = async (to?: () => void) => {
    useApp.setState({ onboarding: false })
    void set({ onboarded: true })
    to?.()
  }
  return (
    <main className="onboarding">
      <div className="onboarding-card">
        <div className="brand"><Logo /><span>Yokuyo</span></div>
        {step === 0 && (
          <>
            <h1>Say something</h1>
            <p>Yokuyo draws the rise and fall of a voice. Try a few words, high and low, and watch the line follow you.</p>
            <MicTest deviceId={settings.micDeviceId} active onHeard={() => { setHeard(true); void refresh() }} onProblem={() => void refresh()} />
            {mics.filter((m) => m.deviceId).length > 1 && <Select label="Microphone" value={settings.micDeviceId ?? ''} onChange={(v) => { setHeard(false); void set({ micDeviceId: v || undefined }) }}
              options={[{ value: '', label: 'System default' }, ...mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label || 'Unnamed microphone' }))]} />}
            <p className="quiet" role="status">{heard ? 'That works. The line is your pitch.' : 'Your voice stays on this computer.'}</p>
          </>
        )}
        {step === 1 && (
          <>
            <h1>Put on headphones</h1>
            <p><Headphones size={20} aria-hidden /> When you speak along, the microphone should hear only you. With speakers it hears the original as well.</p>
            <p>If your sound is Bluetooth, or grades seem late, measure the delay once.</p>
            <Calibrate />
          </>
        )}
        {step === 2 && (
          <>
            <h1>Pick your first line</h1>
            <p>The starter lesson has eight short sentences. Or bring a video you already like.</p>
            <div className="onboarding-pick">
              {sample && <Button variant="voice" onClick={() => finish(() => go({ name: 'studio', mediaId: sample.id }))}><Play size={18} aria-hidden />Start with “{sample.title}”</Button>}
              <Button onClick={() => finish(() => go({ name: 'library' }))}><Link2 size={18} aria-hidden />Use my own video or audio</Button>
            </div>
          </>
        )}
        <footer>
          <span className="steps" aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map((i) => <i key={i} className={i === step ? 'is-on' : ''} />)}</span>
          <Button variant="plain" onClick={() => finish()}>Skip setup</Button>
          {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
          {step < 2 && <Button variant="solid" onClick={() => setStep(step + 1)}>Continue</Button>}
        </footer>
      </div>
    </main>
  )
}
