import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BookOpen, Check, Headphones, Library, Mic, Tv } from 'lucide-react'
import { changeWants, wantsOf } from '@shared/parts'
import type { Want } from '@shared/parts'
import { THEMES } from '@shared/themes'
import type { ThemeChoice } from '@shared/themes'
import { Button, Select } from '@/components/ui'
import { Calibrate } from '@/components/Calibrate'
import { Logo } from '@/components/Logo'
import { MicTest } from '@/components/MicTest'
import { engine } from '@/lib/engine'
import { ThemePicker } from '@/settings/Themes'
import { useApp } from '@/store/app'
import type { Route } from '@/store/app'
import { Connect } from './Connect'
import { Row } from './Row'

const CARDS: { id: Want; name: string; about: string; icon: ReactNode }[] = [
  { id: 'watch', name: 'Watch videos', about: 'With Japanese subtitles. Point at a word to see what it means.', icon: <Tv size={30} aria-hidden /> },
  { id: 'read', name: 'Read books', about: 'Novels and other texts, with the same dictionary one point away.', icon: <BookOpen size={30} aria-hidden /> },
  { id: 'speak', name: 'Practice speaking', about: 'Say lines after the original and see how close your pitch comes.', icon: <Mic size={30} aria-hidden /> },
]
const SOME_THEMES: readonly ThemeChoice[] = ['system', 'dark', 'light', 'sakura', 'mocha', 'tokyo-night', 'nord', 'rose-pine-dawn']

function Look() {
  const [all, setAll] = useState(() => !SOME_THEMES.includes(useApp.getState().settings.theme))
  if (all) return <div className="ob-scroll"><ThemePicker /></div>
  return <><ThemePicker only={SOME_THEMES} /><Button variant="plain" className="ob-more" onClick={() => setAll(true)}>Show all {THEMES.length} themes</Button></>
}

function Microphone() {
  const { settings, set } = useApp()
  const [heard, setHeard] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([])
  const refresh = () => engine.listMics().then(setMics, () => {})
  useEffect(() => { void refresh() }, [])
  return (
    <>
      <p>Try a few words, high and low, and watch the line follow you.</p>
      <MicTest deviceId={settings.micDeviceId} active={!busy} onHeard={() => { setHeard(true); void refresh() }} onProblem={() => void refresh()} />
      <p className="quiet" role="status">{heard ? 'That works. The line is your pitch.' : 'Your voice stays on this computer.'}</p>
      {mics.filter((m) => m.deviceId).length > 1 && <Select label="Microphone" value={settings.micDeviceId ?? ''} onChange={(v) => { setHeard(false); void set({ micDeviceId: v || undefined }) }}
        options={[{ value: '', label: 'System default' }, ...mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label || 'Unnamed microphone' }))]} />}
      <ul className="ob-rows">
        <Row name={<><Headphones size={18} aria-hidden /> Wear headphones</>} about="So the microphone hears only you when you speak along" />
        <Row name="Bluetooth, or grades that come late?" about="Measure the delay once" action={measuring ? 'Close' : 'Measure'} busy={busy} onAction={() => setMeasuring(!measuring)}>{measuring && <Calibrate onBusy={setBusy} />}</Row>
      </ul>
    </>
  )
}

/** The first thing anybody sees, and again from Settings, Parts of Yokuyo. Then it starts from what is on. */
export function Onboarding() {
  const { settings, set, go, items } = useApp()
  const [again] = useState(settings.onboarded)
  const [before] = useState(settings)
  /** what the parts are set to by now */
  const [applied, setApplied] = useState(() => wantsOf(settings))
  const [wants, setWants] = useState<Want[]>(() => (!again && applied.length === CARDS.length ? [] : applied))
  const [at, setAt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const steps = ['want', 'look', 'connect', ...(wants.includes('speak') || !wants.length ? ['speak'] : []), 'ready']
  const step = steps[at]
  const sample = items.find((i) => i.source.type === 'sample')
  useEffect(() => { if (at > 0) heading.current?.focus() }, [at])
  const finish = (to?: Route) => {
    useApp.setState({ onboarding: false })
    if (!again) void set({ onboarded: true })
    if (to) go(to)
  }
  const next = () => {
    if (step === 'want') {
      const patch = changeWants(settings, applied, wants, before)
      if (Object.keys(patch).length) void set(patch)
      setApplied(wants)
    }
    setAt(at + 1)
  }
  const title = (text: string) => <h1 ref={heading} tabIndex={-1}>{text}</h1>
  return (
    <main className="onboarding">
      <div className="onboarding-card" key={step}>
        <div className="brand"><Logo /><span>Yokuyo</span></div>
        {step === 'want' && (
          <>
            {title('What do you want to do?')}
            <p>Pick one or more. The rest is turned off, so it isn’t in your way. You can turn it on later in Settings.</p>
            <div className="ob-wants" role="group" aria-label="What you want to do">
              {CARDS.map((c) => {
                const on = wants.includes(c.id)
                return (
                  <label key={c.id} className="ob-want">
                    <input type="checkbox" className="sr-only" aria-label={c.name} aria-describedby={`want-${c.id}`} checked={on} onChange={() => setWants(on ? wants.filter((w) => w !== c.id) : [...wants, c.id])} />
                    <i aria-hidden><Check size={16} strokeWidth={3} /></i>
                    {c.icon}<strong>{c.name}</strong><span id={`want-${c.id}`}>{c.about}</span>
                  </label>
                )
              })}
            </div>
          </>
        )}
        {step === 'look' && <>{title('Pick a look')}<p>Green is the original voice and pink is yours, whatever the theme.</p><Look /></>}
        {step === 'connect' && <>{title('Bring what you already use')}<p>Nothing here is needed. Leave out what you don’t have, and find it later in Settings.</p><Connect jellyfin={wants.includes('watch')} /></>}
        {step === 'speak' && <>{title('Say something')}<Microphone /></>}
        {step === 'ready' && (
          <>
            {title('You’re ready')}
            <p>Where do you want to start?</p>
            <ul className="ob-rows">
              {wants.includes('watch') && (
                <li><div className="tool">
                  <div><strong>Watch videos</strong><span className="quiet">{settings.jellyfin ? 'From Jellyfin, or add a YouTube link or a file in the library' : 'Paste a YouTube link or open a file in the library'}</span></div>
                  <Button onClick={() => finish({ name: settings.jellyfin ? 'jellyfin' : 'library' })}><Tv size={18} aria-hidden />{settings.jellyfin ? 'Open Jellyfin' : 'Add a video'}</Button>
                </div></li>
              )}
              {wants.includes('read') && <li><div className="tool"><div><strong>Read books</strong><span className="quiet">Open an EPUB or text file, or paste a text</span></div><Button onClick={() => finish({ name: 'books' })}><BookOpen size={18} aria-hidden />Add a book</Button></div></li>}
              {wants.includes('speak') && sample && <li><div className="tool"><div><strong>Practice speaking</strong><span className="quiet">“{sample.title}” has eight short sentences to begin with</span></div><Button variant="voice" onClick={() => finish({ name: 'studio', mediaId: sample.id })}><Mic size={18} aria-hidden />Practice “{sample.title}”</Button></div></li>}
            </ul>
            <p className="quiet">To see this page again, open Settings, Parts of Yokuyo.</p>
          </>
        )}
        <footer>
          <span className="steps" role="img" aria-label={`Step ${at + 1} of ${steps.length}`}>{steps.map((s, i) => <i key={s} className={i === at ? 'is-on' : ''} />)}</span>
          {step !== 'ready' && <Button variant="plain" onClick={() => finish()}>{again ? 'Close' : 'Skip setup'}</Button>}
          {at > 0 && <Button onClick={() => setAt(at - 1)}>Back</Button>}
          {step === 'ready' ? <Button variant="solid" onClick={() => finish({ name: 'library' })}><Library size={18} aria-hidden />Go to the library</Button>
            : <Button variant="solid" disabled={!wants.length} onClick={next}>Continue</Button>}
        </footer>
      </div>
    </main>
  )
}
