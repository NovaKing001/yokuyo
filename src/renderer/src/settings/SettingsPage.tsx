import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Dialog, Progress, Segmented, Select, Slider, Switch } from '@/components/ui'
import { Calibrate } from '@/components/Calibrate'
import { MicTest } from '@/components/MicTest'
import { engine } from '@/lib/engine'
import { plural } from '@/lib/format'
import { usePart } from '@/lib/parts'
import { loadCustomCss, saveCustomCss } from '@/lib/theme'
import { useApp } from '@/store/app'
import { AnkiSettings, KnownSettings } from './Anki'
import { BooksSettings } from './Books'
import { JimakuSettings } from './Jimaku'
import { DictionarySettings } from './Dictionaries'
import { PartsSettings } from './Parts'
import { SETTINGS_SECTIONS } from './sections'
import { ShortcutSettings } from './Shortcuts'
import { ThemePicker } from './Themes'
import { WhisperSettings } from './Whisper'
import { JellyfinSettings, PopupSettings, WatchSettings } from './Watching'
import { VoiceSetup } from '@/say/VoiceSetup'
import { VOICES, voiceStyle } from '@shared/voices'
import { HeightSetting } from '@/studio/Emulate'
import { ByEarSwitch } from '@/studio/ByEar'
import { BackingSetting, CountdownSetting, GuideVolume, LiveFeedbackSetting, LivePitchSetting, LoopSetting, MetronomeSetting, PlaylistRounds } from '@/studio/Controls'
import { SpokenColor } from './SpokenColor'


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
  const speakers = usePart('speakers')
  const [v, setV] = useState(settings.strictness)
  useEffect(() => setV(settings.strictness), [settings.strictness])
  return (
    <Section id="grading" title="Grading">
      <Slider label="How strict" min={0} max={1} step={0.05} value={v} format={(x) => strictnessText(x).split('.')[0]} onChange={setV} onCommit={(x) => set({ strictness: x })} />
      <p className="strictness-text" role="status">{strictnessText(v).split('. ').slice(1).join('. ')} The ribbon on the stage gets wider or narrower to match.</p>
      <Switch label="Song mode" hint="Compares the actual notes, in any octave. Leave it off for speech: then only the melody counts, whatever the height of your voice. Not used while you emulate a voice." checked={settings.songMode} onChange={(x) => set({ songMode: x })} />
      <Switch label="Emulate the voice" hint={`Also compares the height, range and pace of your voice with the speaker’s.${speakers ? ' People you follow on the Speakers page have a switch of their own.' : ''}`} checked={settings.emulate} onChange={(x) => set({ emulate: x })} />
      <HeightSetting />
    </Section>
  )
}

function Practice() {
  const progress = usePart('progress')
  const { settings: s, set } = useApp()
  return (
    <Section id="practice" title="Practice">
      <Select label="Goal for a day" value={String(s.dailyGoalLines)} onChange={(v) => set({ dailyGoalLines: +v })} options={[...new Set([5, 10, 20, 30, 50, 100, s.dailyGoalLines])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: plural(n, 'line') }))} />
      <Slider label="Volume of the original" min={0} max={1} step={0.05} value={s.muted ? 0 : s.volume} format={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} onChange={(v) => set({ volume: v, muted: false })} />
      <ByEarSwitch />
      <CountdownSetting />
      <BackingSetting />
      {!s.backing && <GuideVolume />}
      <LivePitchSetting />
      <LoopSetting />
      <Switch label="Loop playlist" hint="Collects lines and loops them one after the other. Has a page of its own, “Loops”" checked={s.playlist} onChange={(v) => set({ playlist: v })} />
      {s.playlist && <PlaylistRounds />}
      <Switch label="Try a word in sentences" hint="Adds a button in the dictionary and at picked words. You say the word alone, with が and in up to three sentences, and see whether its accent holds" checked={s.wordSentences} onChange={(v) => set({ wordSentences: v })} />
      <LiveFeedbackSetting />
      <MetronomeSetting />
      <Switch label="Move on to the next line by itself" hint="After a B or better in “Listen, then repeat”" checked={s.autoAdvance} onChange={(v) => set({ autoAdvance: v })} />
      <Switch label="Correct my pitch too" hint="After your own voice you hear it again with the original’s pitch, so you can tell what was off" checked={s.correctPitch} onChange={(v) => set({ correctPitch: v })} />
      <Switch label="Keep my recordings" hint={`${progress ? 'So you can listen to old takes on the Progress page. ' : ''}Grades are kept either way.`} checked={s.saveTakes} onChange={(v) => set({ saveTakes: v })} />
    </Section>
  )
}

function Look() {
  const { settings: s, set } = useApp()
  return (
    <Section id="look" title="Look">
      <ThemePicker />
      <SpokenColor />
      <Switch label="Highlight the word I point at" hint="In books, Watch and Practice, also without the pop-up. It is the word that the number keys mark" checked={s.hoverWord} onChange={(v) => set({ hoverWord: v })} />
      <Switch label="Furigana in Practice" hint="On every word of the line. Watch and books have their own choice, in their sections" checked={s.showFurigana} onChange={(v) => set({ showFurigana: v })} />
      <Switch label="Listen for readings" hint="When a word can be read in several ways, like 方 (ほう or かた), Yokuyo uses the one it hears in the original" checked={s.hearReadings} onChange={(v) => set({ hearReadings: v })} />
      <Switch label="Dictionary accent" hint="A line over the high kana, with a hook where the pitch drops, in the color of its pattern" checked={s.showAccent} onChange={(v) => set({ showAccent: v })} />
      <Switch label="Romaji" checked={s.showRomaji} onChange={(v) => set({ showRomaji: v })} />
      <Switch label="IPA" hint="The line in phonetic script: how each sound is really said" checked={s.showIpa} onChange={(v) => set({ showIpa: v })} />
      <Switch label="Translation" hint="When the item has a second subtitle track" checked={s.showTranslation} onChange={(v) => set({ showTranslation: v })} />
    </Section>
  )
}

function Voice() {
  const { settings: s, set, voice } = useApp()
  const say = usePart('say')
  return (
    <Section id="voice" title="Voice">
      <p>{say ? 'A synthetic voice says the sentences you type under “Say anything”.' : 'A synthetic voice says words that have no real recording.'}</p>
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

function Memory() {
  const { settings: s, set } = useApp()
  return (
    <Section id="memory" title="Memory">
      <Switch label="Free memory when resting" hint="When nothing has needed the dictionary or your pitch for about two minutes, Yokuyo gives their memory back to your computer. The next look-up or practice then takes about two seconds longer to start." checked={s.freeMemory} onChange={(v) => set({ freeMemory: v })} />
    </Section>
  )
}

function CustomCss() {
  const [css, setCss] = useState(loadCustomCss)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Section id="css" title="Custom CSS">
      <p className="quiet">Applied as you type, on top of everything. Colors are variables on :root, for example --ground, --original, --voice, --gold and --text. The stage reads them too.</p>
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

const show = (section: string) => document.getElementById(`set-${section}`)?.scrollIntoView()

/** Settings beside the video that is open. It waits meanwhile and shows at once what a change does to it. */
export function SettingsOver({ section, request }: { section?: string; /** a new one goes to its section again */ request: object }) {
  const close = useApp((s) => s.closeSettings)
  // After the dialog has opened: before that there is nothing to scroll.
  useEffect(() => { if (section) show(section) }, [section, request])
  return <Dialog title="Settings" onClose={close} className="settings-over"><SettingsPage over /></Dialog>
}

/** The sections in groups, so that each is found by what it is for. */
const GROUPS: [string, string[]][] = [
  ['Practice', ['microphone', 'grading', 'practice']],
  ['Watch and read', ['watching', 'books', 'jellyfin', 'jimaku', 'whisper']],
  ['Words', ['popup', 'known', 'dictionaries', 'anki']],
  ['Yokuyo', ['look', 'shortcuts', 'parts', 'voice', 'downloads', 'memory', 'css']],
]
const NAMES: Record<string, string> = { popup: 'Pop-up', known: 'Word statuses', whisper: 'Whisper', downloads: 'YouTube', parts: 'Parts on or off' }

/** Leaves only the rows that have the words in them. A section whose name fits stays whole. */
function useFind(page: React.RefObject<HTMLDivElement | null>, text: string) {
  const [none, setNone] = useState(false)
  useEffect(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const has = (el: Element) => { const t = (el.textContent ?? '').toLowerCase(); return words.every((w) => t.includes(w)) }
    let any = false
    for (const section of page.current?.querySelectorAll<HTMLElement>('.set-section') ?? []) {
      const whole = !words.length || has(section.querySelector('h2')!)
      let seen = whole
      for (const row of section.querySelectorAll<HTMLElement>(':scope > :not(h2), .pop-look > *')) {
        if (row.matches('.pop-look')) { row.hidden = false; continue }
        const on = whole || (!row.matches('p, h3') && has(row))
        row.toggleAttribute('data-unfound', !on)
        seen ||= on
      }
      section.toggleAttribute('data-unfound', !seen)
      any ||= seen
    }
    setNone(!any)
  }, [text, page])
  return none
}

export function SettingsPage({ section, over }: { section?: string; over?: boolean }) {
  const books = usePart('books')
  const names = useMemo(() => new Map<string, string>(SETTINGS_SECTIONS.filter(([id]) => id !== 'books' || books).map(([id, name]) => [id, NAMES[id] ?? name])), [books])
  const [current, setCurrent] = useState<string>(section ?? 'practice')
  const [find, setFind] = useState('')
  const page = useRef<HTMLDivElement>(null)
  const none = useFind(page, find)
  useEffect(() => { if (section) { setCurrent(section); setFind('') } }, [section])
  const all: Record<string, ReactNode> = {
    microphone: <Microphone />, grading: <Grading />, practice: <Practice />, look: <Look />, parts: <PartsSettings Section={Section} />, shortcuts: <ShortcutSettings Section={Section} />, watching: <WatchSettings Section={Section} />,
    books: <BooksSettings Section={Section} />, popup: <PopupSettings Section={Section} />, known: <KnownSettings Section={Section} />, dictionaries: <DictionarySettings Section={Section} />, jellyfin: <JellyfinSettings Section={Section} />, jimaku: <JimakuSettings Section={Section} />,
    whisper: <WhisperSettings Section={Section} />, voice: <Voice />, downloads: <Downloads />, anki: <AnkiSettings Section={Section} />, memory: <Memory />, css: <CustomCss />,
  }
  const finding = !!find.trim()
  const ids = finding ? GROUPS.flatMap(([, l]) => l).filter((id) => names.has(id)) : [current]
  const main = <div className="settings-main">{none && <p className="quiet">No setting has “{find.trim()}”.</p>}{ids.map((id) => <Fragment key={id}>{all[id]}</Fragment>)}</div>
  const search = <label className="set-find"><Search size={17} aria-hidden /><span className="sr-only">Search the settings</span><input type="search" value={find} placeholder="Search" onChange={(e) => setFind(e.target.value)} /></label>
  if (over) {
    return (
      <>
        <Select hideLabel label="Section" value={current} options={[...names].map(([value, label]) => ({ value, label }))} onChange={setCurrent} />
        <div ref={page} className="settings-main">{main}</div>
      </>
    )
  }
  return (
    <main className="page settings-page" ref={page}>
      <h1>Settings</h1>
      <nav aria-label="Settings sections" className="settings-nav">
        {search}
        {GROUPS.map(([group, list]) => <div key={group} role="group" aria-label={group}><h2>{group}</h2>{list.filter((id) => names.has(id)).map((id) => <button key={id} type="button" aria-current={(!finding && current === id) || undefined} onClick={() => { setFind(''); setCurrent(id); page.current?.scrollTo(0, 0) }}>{names.get(id)}</button>)}</div>)}
      </nav>
      {main}
    </main>
  )
}
