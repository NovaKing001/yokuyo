import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { AnkiFieldSource, Settings } from '@shared/types'
import { Button, Progress, Segmented, Select, Slider, Switch } from '@/components/ui'
import { Calibrate } from '@/components/Calibrate'
import { MicTest } from '@/components/MicTest'
import { engine } from '@/lib/engine'
import { message, plural } from '@/lib/format'
import { loadCustomCss, saveCustomCss } from '@/lib/theme'
import { useApp } from '@/store/app'
import { DictionarySettings } from './Dictionaries'
import { WhisperSettings } from './Whisper'
import { VoiceSetup } from '@/say/VoiceSetup'
import { VOICES, voiceStyle } from '@shared/voices'
import { HeightSetting } from '@/studio/Emulate'
import { ByEarSwitch } from '@/studio/ByEar'
import { CountdownSetting, LiveFeedbackSetting, MetronomeSetting } from '@/studio/Controls'

const SECTIONS = [['microphone', 'Microphone'], ['grading', 'Grading'], ['practice', 'Practice'], ['look', 'Look'], ['dictionaries', 'Dictionaries'], ['whisper', 'Whisper'], ['voice', 'Voice'], ['downloads', 'Downloads'], ['anki', 'Anki'], ['css', 'Custom CSS']] as const

export function strictnessText(v: number): string {
  if (v < 0.2) return 'Relaxed. Getting the general melody right is enough. Good for fast speech and brand new lines.'
  if (v < 0.4) return 'Easy going. Small slips cost little, but a rise where the original falls still shows.'
  if (v <= 0.6) return 'Normal. Most kana should be within about a semitone and a half of the original.'
  if (v <= 0.8) return 'Demanding. The shape has to match closely, and late or early kana cost points.'
  return 'Strict. Only a near copy scores high. Best for lines you already know well.'
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={`set-${id}`} aria-labelledby={`h-${id}`} className="set-section"><h2 id={`h-${id}`}>{title}</h2>{children}</section>
}

function Microphone() {
  const { settings, set } = useApp()
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([])
  const [testing, setTesting] = useState(false)
  const [calibrating, setCalibrating] = useState(false)
  useEffect(() => { engine.listMics().then(setMics, () => {}) }, [testing])
  return (
    <Section id="microphone" title="Microphone">
      <Select label="Input" value={settings.micDeviceId ?? ''} onChange={(v) => set({ micDeviceId: v || undefined })}
        options={[{ value: '', label: 'System default' }, ...mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label || 'Unnamed microphone' }))]} />
      <Button onClick={() => setTesting(!testing)}>{testing ? 'Stop the test' : 'Test the microphone'}</Button>
      {testing && !calibrating && <MicTest deviceId={settings.micDeviceId} active />}
      <h3>Delay between sound and microphone</h3>
      <Calibrate onBusy={setCalibrating} />
    </Section>
  )
}

function Grading() {
  const { settings, set } = useApp()
  const [v, setV] = useState(settings.strictness)
  useEffect(() => setV(settings.strictness), [settings.strictness])
  return (
    <Section id="grading" title="Grading">
      <Slider label="How strict" min={0} max={1} step={0.05} value={v} format={(x) => strictnessText(x).split('.')[0]} onChange={setV} onCommit={(x) => set({ strictness: x })} />
      <p className="strictness-text" role="status">{strictnessText(v).split('. ').slice(1).join('. ')} The ribbon on the stage gets wider or narrower to match.</p>
      <Switch label="Song mode" hint="Compares the actual notes, in any octave. Leave it off for speech: then only the melody counts, whatever the height of your voice. Not used while you emulate a voice." checked={settings.songMode} onChange={(x) => set({ songMode: x })} />
      <Switch label="Emulate the voice" hint="Also compares the height, range and pace of your voice with the speaker’s. People you follow on the Speakers page have a switch of their own." checked={settings.emulate} onChange={(x) => set({ emulate: x })} />
      <HeightSetting />
    </Section>
  )
}

function Practice() {
  const { settings: s, set } = useApp()
  return (
    <Section id="practice" title="Practice">
      <Select label="Goal for a day" value={String(s.dailyGoalLines)} onChange={(v) => set({ dailyGoalLines: +v })} options={[...new Set([5, 10, 20, 30, 50, 100, s.dailyGoalLines])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: plural(n, 'line') }))} />
      <Slider label="Volume of the original" min={0} max={1} step={0.05} value={s.muted ? 0 : s.volume} format={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} onChange={(v) => set({ volume: v, muted: false })} />
      <ByEarSwitch />
      <CountdownSetting />
      <LiveFeedbackSetting />
      <MetronomeSetting />
      <Switch label="Move on to the next line by itself" hint="After a B or better in “Listen, then repeat”" checked={s.autoAdvance} onChange={(v) => set({ autoAdvance: v })} />
      <Switch label="Correct my pitch too" hint="After your own voice you hear it again with the original’s pitch, so you can tell what was off" checked={s.correctPitch} onChange={(v) => set({ correctPitch: v })} />
      <Switch label="Keep my recordings" hint="So you can listen to old takes on the Progress page. Grades are kept either way." checked={s.saveTakes} onChange={(v) => set({ saveTakes: v })} />
    </Section>
  )
}

function Look() {
  const { settings: s, set } = useApp()
  return (
    <Section id="look" title="Look">
      <div className="field"><span className="field-label">Theme</span>
        <Segmented label="Theme" value={s.theme} onChange={(v) => set({ theme: v })} options={[{ value: 'system', label: 'Same as system' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div>
      <Switch label="Furigana" checked={s.showFurigana} onChange={(v) => set({ showFurigana: v })} />
      <Switch label="Dictionary accent" hint="A line over the high kana, with a hook where the pitch drops, in the colour of its pattern" checked={s.showAccent} onChange={(v) => set({ showAccent: v })} />
      <Switch label="Romaji" checked={s.showRomaji} onChange={(v) => set({ showRomaji: v })} />
      <Switch label="IPA" hint="The line in phonetic script: how each sound is really said" checked={s.showIpa} onChange={(v) => set({ showIpa: v })} />
      <Switch label="Translation" hint="When the item has a second subtitle track" checked={s.showTranslation} onChange={(v) => set({ showTranslation: v })} />
    </Section>
  )
}

function Voice() {
  const { settings: s, set, voice } = useApp()
  return (
    <Section id="voice" title="Voice">
      <p>A synthetic voice says the sentences you type under “Say anything”.</p>
      <VoiceSetup />
      {voice?.installed && <Select label="Who speaks" value={String(voiceStyle(s.voiceStyle))} onChange={(v) => set({ voiceStyle: +v })} options={VOICES.map((v) => ({ value: String(v.style), label: v.name }))} />}
    </Section>
  )
}

const SOURCE = { managed: 'installed by Yokuyo', system: 'from your system', custom: 'your own choice', bundled: 'comes with Yokuyo' }
const BROWSERS = ['firefox', 'chrome', 'chromium', 'brave', 'edge', 'vivaldi', 'opera', 'safari']
function Downloads() {
  const { settings: s, set, tools, toolProgress, refreshTools, fail, toast } = useApp()
  const [busy, setBusy] = useState(false)
  useEffect(() => { void refreshTools() }, [refreshTools])
  const install = async () => {
    setBusy(true)
    try {
      const next = await window.yokuyo.tools.installYtdlp()
      useApp.setState({ tools: next, toolProgress: null })
      toast(next.ytdlp.version ? `yt-dlp ${next.ytdlp.version} is ready` : 'yt-dlp is ready', 'good')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const choose = async (key: 'ytdlpPath' | 'ffmpegPath') => {
    try {
      const p = await window.yokuyo.dialogs.pickExecutable()
      if (p) { await set({ [key]: p }); await refreshTools() }
    } catch (e) { fail(e) }
  }
  const reset = async (key: 'ytdlpPath' | 'ffmpegPath') => { await set({ [key]: undefined }); await refreshTools() }
  return (
    <Section id="downloads" title="Downloads">
      <div className="tool">
        <div><strong>yt-dlp</strong><span className="quiet">{!tools ? 'Checking' : tools.ytdlp.ok ? `Version ${tools.ytdlp.version ?? 'unknown'}, ${SOURCE[tools.ytdlp.source ?? 'system']}` : 'Not installed yet. The first download installs it.'}</span></div>
        <Button disabled={busy} onClick={install}>{busy ? 'Working' : tools?.ytdlp.ok ? 'Update' : 'Install'}</Button>
        {s.ytdlpPath ? <Button variant="plain" onClick={() => reset('ytdlpPath')}>Use the default</Button> : <Button variant="plain" onClick={() => choose('ytdlpPath')}>Choose another</Button>}
        {busy && <Progress value={toolProgress ?? undefined} label="Installing yt-dlp" />}
      </div>
      <p className="quiet">YouTube changes often. If downloads start to fail, update this first.</p>
      <div className="tool">
        <div><strong>ffmpeg</strong><span className="quiet">{!tools ? 'Checking' : tools.ffmpeg.ok ? `Version ${tools.ffmpeg.version ?? 'unknown'}, ${SOURCE[tools.ffmpeg.source ?? 'system']}` : 'Not found. Install it with your package manager or choose it here.'}</span></div>
        {s.ffmpegPath ? <Button variant="plain" onClick={() => reset('ffmpegPath')}>Use the default</Button> : <Button variant="plain" onClick={() => choose('ffmpegPath')}>Choose another</Button>}
      </div>
      <Select label="Use my YouTube login from" value={s.cookiesFromBrowser ?? ''} onChange={(v) => set({ cookiesFromBrowser: v || undefined })}
        options={[{ value: '', label: 'No browser' }, ...BROWSERS.map((b) => ({ value: b, label: b[0].toUpperCase() + b.slice(1) }))]} />
      <p className="quiet">Lets yt-dlp read that browser’s cookies and download as you, so YouTube can tie the downloads to your account. Only needed for age-restricted or members’ videos.</p>
    </Section>
  )
}

const FIELD_SOURCES: Record<AnkiFieldSource, string> = {
  none: 'Leave alone', sentence: 'Sentence', sentenceFurigana: 'Sentence with furigana', sentenceAudio: 'Sound of the line', picture: 'Picture from the video', translation: 'Translation', source: 'Title and time',
}
function Anki() {
  const { settings, set, fail } = useApp()
  const a = settings.anki
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | { error: string }>('idle')
  const [decks, setDecks] = useState<string[]>([])
  const [types, setTypes] = useState<string[]>([])
  const [fields, setFields] = useState<string[]>([])
  const patch = (p: Partial<Settings['anki']>) => set({ anki: { ...useApp.getState().settings.anki, ...p } })
  const connect = async () => {
    setState('busy')
    try {
      const r = await window.yokuyo.anki.ping()
      if (!r.ok) return setState({ error: r.error ?? 'Anki did not answer. Open Anki and check that the AnkiConnect add-on is installed.' })
      const [d, t] = await Promise.all([window.yokuyo.anki.decks(), window.yokuyo.anki.noteTypes()])
      setDecks(d)
      setTypes(t)
      const nt = useApp.getState().settings.anki.noteType
      if (nt && t.includes(nt)) setFields(await window.yokuyo.anki.fields(nt))
      setState('ok')
    } catch (e) { setState({ error: message(e) }) }
  }
  useEffect(() => { if (a.enabled) void connect() }, [a.enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const chooseType = async (noteType: string) => {
    await patch({ noteType, fieldMap: {} })
    if (!noteType) return setFields([])
    try {
      const [f, guess] = await Promise.all([window.yokuyo.anki.fields(noteType), window.yokuyo.anki.guessFieldMap(noteType)])
      if (useApp.getState().settings.anki.noteType !== noteType) return
      setFields(f)
      await patch({ fieldMap: guess })
    } catch (e) { fail(e) }
  }
  const withOwn = (list: string[], own: string) => (own && !list.includes(own) ? [own, ...list] : list)
  return (
    <Section id="anki" title="Anki">
      <Switch label="Send lines to Anki" hint="Needs Anki open with the AnkiConnect add-on" checked={a.enabled} onChange={(v) => patch({ enabled: v })} />
      {a.enabled && (
        <>
          <div className="anki-connect">
            <label className="field"><span className="field-label">AnkiConnect address</span>
              <input type="url" defaultValue={a.url} onBlur={(e) => { if (e.target.value !== a.url) void patch({ url: e.target.value.trim() }) }} /></label>
            <Button disabled={state === 'busy'} onClick={connect}>{state === 'busy' ? 'Connecting' : 'Test the connection'}</Button>
          </div>
          <p role="status" className={typeof state === 'object' ? 'is-error' : 'quiet'}>{typeof state === 'object' ? state.error : state === 'ok' ? 'Connected to Anki.' : ''}</p>
          <Select label="Deck for new cards" value={a.deck} disabled={state !== 'ok'} onChange={(deck) => patch({ deck })} options={[{ value: '', label: 'Choose a deck' }, ...withOwn(decks, a.deck).map((d) => ({ value: d, label: d }))]} />
          <Select label="Note type" value={a.noteType} disabled={state !== 'ok'} onChange={chooseType} options={[{ value: '', label: 'Choose a note type' }, ...withOwn(types, a.noteType).map((d) => ({ value: d, label: d }))]} />
          {fields.length > 0 && (
            <fieldset className="field-map">
              <legend className="field-label">What goes in each field</legend>
              {fields.map((f) => <Select key={f} label={f} value={a.fieldMap[f] ?? 'none'} onChange={(v) => patch({ fieldMap: { ...a.fieldMap, [f]: v as AnkiFieldSource } })} options={Object.entries(FIELD_SOURCES).map(([value, label]) => ({ value, label }))} />)}
            </fieldset>
          )}
          <label className="field"><span className="field-label">Tags</span>
            <input type="text" defaultValue={a.tags.join(' ')} onBlur={(e) => patch({ tags: e.target.value.split(/\s+/).filter(Boolean) })} /></label>
        </>
      )}
    </Section>
  )
}

function CustomCss() {
  const [css, setCss] = useState(loadCustomCss)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Section id="css" title="Custom CSS">
      <p className="quiet">Applied as you type, on top of everything. Colours are variables on :root, for example --ground, --original, --voice, --gold and --text. The stage reads them too.</p>
      <label className="field"><span className="sr-only">Custom CSS</span>
        <textarea className="code" rows={10} spellCheck={false} value={css} placeholder={':root {\n  --voice: #ffb454;\n}\n.lyric-line { font-weight: 500; }'}
          onChange={(e) => {
            const v = e.target.value
            setCss(v)
            clearTimeout(timer.current)
            timer.current = window.setTimeout(() => saveCustomCss(v), 250)
          }} onBlur={() => saveCustomCss(css)} /></label>
      {css && <Button onClick={() => { setCss(''); saveCustomCss('') }}>Clear</Button>}
    </Section>
  )
}

export function SettingsPage({ section }: { section?: string }) {
  const [current, setCurrent] = useState<string>(section ?? SECTIONS[0][0])
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    if (section) document.getElementById(`set-${section}`)?.scrollIntoView()
  }, [section])
  useEffect(() => {
    const el = page.current!
    const onScroll = () => {
      const line = el.getBoundingClientRect().top + 120
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4 && el.scrollTop > 0
      const seen = SECTIONS.filter(([id]) => (document.getElementById(`set-${id}`)?.getBoundingClientRect().top ?? Infinity) <= line)
      setCurrent(atEnd ? SECTIONS[SECTIONS.length - 1][0] : seen[seen.length - 1]?.[0] ?? SECTIONS[0][0])
    }
    el.addEventListener('scroll', onScroll)
    return () => el.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <main className="page settings-page" ref={page}>
      <h1>Settings</h1>
      <nav aria-label="Settings sections" className="settings-nav">
        {SECTIONS.map(([id, name]) => <button key={id} type="button" aria-current={current === id || undefined} onClick={() => { document.getElementById(`set-${id}`)?.scrollIntoView(); setCurrent(id) }}>{name}</button>)}
      </nav>
      <div className="settings-main">
        <Microphone /><Grading /><Practice /><Look /><DictionarySettings Section={Section} /><WhisperSettings Section={Section} /><Voice /><Downloads /><Anki /><CustomCss />
      </div>
    </main>
  )
}
