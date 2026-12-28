import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Eye, Keyboard, Maximize2, Mic, MicOff, Minimize2, Minus, Pause, Play, Plus, Repeat, Repeat1, Square, Volume1, Volume2, VolumeX } from 'lucide-react'
import type { LoopUntil, PracticeMode } from '@shared/types'
import { Button, IconButton, Popover, Segmented, Select, Slider, Switch } from '@/components/ui'
import { MicMeter } from '@/components/MicMeter'
import { engine } from '@/lib/engine'
import { clock, plural } from '@/lib/format'
import { MIC_HELP } from '@/lib/mic'
import { loopLength } from '@/lib/loop'
import { pickCount } from '@/lib/wordgraph'
import { sameRange } from '@/lib/words'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'
import { ByEarSwitch, ByEarToggle } from './ByEar'
import { useWholeLine } from './WordPick'

export const RATES = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.25]
export function stepRate(d: 1 | -1) {
  const { settings, set } = useApp.getState()
  const at = RATES.reduce((best, r, i) => (Math.abs(r - settings.playbackRate) < Math.abs(RATES[best] - settings.playbackRate) ? i : best), 0)
  void set({ playbackRate: RATES[Math.min(RATES.length - 1, Math.max(0, at + d))] })
}

export function Speed() {
  const rate = useApp((s) => s.settings.playbackRate)
  return (
    <div className="rate" role="group" aria-label="Speed">
      <IconButton label="Slower" shortcut="slower" disabled={rate <= RATES[0]} onClick={() => stepRate(-1)}><Minus size={16} /></IconButton>
      <button type="button" className="rate-now" data-tip="Back to normal speed" onClick={() => useApp.getState().set({ playbackRate: 1 })}>{rate}×</button>
      <IconButton label="Faster" shortcut="faster" disabled={rate >= RATES[RATES.length - 1]} onClick={() => stepRate(1)}><Plus size={16} /></IconButton>
    </div>
  )
}

export function stepVolume(d: 1 | -1) {
  const { settings: s, set } = useApp.getState()
  // Louder brings a muted original back as it was.
  if (s.muted) return void (d > 0 && set({ muted: false }))
  void set({ volume: Math.min(1, Math.max(0, Math.round(s.volume * 20 + d * 2) / 20)) })
}
export function toggleMute() {
  const { settings: s, set } = useApp.getState()
  void set(s.volume === 0 ? { volume: 0.5, muted: false } : { muted: !s.muted })
}
export function Volume() {
  const { volume, muted } = useApp((s) => s.settings)
  const set = useApp((s) => s.set)
  const now = muted ? 0 : volume
  const Icon = now === 0 ? VolumeX : now < 0.5 ? Volume1 : Volume2
  return (
    <div className="volume" role="group" aria-label="Volume of the original">
      <IconButton label={now === 0 ? 'Sound of the original is off' : 'Mute the original'} shortcut="mute" onClick={toggleMute}><Icon size={20} /></IconButton>
      <div data-tip={`Volume of the original, ${Math.round(now * 100)}%`}><Slider hideLabel label="Volume of the original" min={0} max={1} step={0.05} value={now} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ volume: v, muted: false })} /></div>
    </div>
  )
}

const MODES: Record<PracticeMode, [string, string]> = {
  shadow: ['Listen, then repeat', 'Hear the line, then say it on your own.'],
  karaoke: ['Speak along', 'Talk over the original while the lines roll by.'],
  loop: ['Loop', 'Shadow one line on repeat and watch your pitch. Nothing is graded.'],
}

export function ModeSwitch() {
  const c = useController()
  const mode = useApp((s) => s.settings.mode)
  const check = useApp((s) => s.settings.loopCheck)
  return (
    <div className="mode">
      <Segmented label="How to practice" value={mode} options={(['shadow', 'karaoke', 'loop'] as const).map((m) => ({ value: m, label: MODES[m][0] }))}
        onChange={(m) => c.setMode(m)} />
      <p>{mode === 'loop' && check ? 'Record the line, shadow it on repeat, record it again.' : MODES[mode][1]}</p>
      <ByEarToggle />
    </div>
  )
}

/** Shared by the Studio menu and the Settings page. */
export function CountdownSetting() {
  const { settings: s, set } = useApp()
  return (
    <>
      <Switch label="Count down before I speak" hint="In “Listen, then repeat”, after the original has played. The line starts moving when it reaches zero" checked={s.countdown} onChange={(v) => set({ countdown: v })} />
      {s.countdown && <Slider label="Countdown length" min={1} max={10} step={1} value={s.countdownSec} format={(v) => plural(v, 'second')} onChange={(v) => set({ countdownSec: v })} />}
    </>
  )
}

/** Shared by the Studio menu and the Settings page. */
export function MetronomeSetting() {
  const { settings: s, set } = useApp()
  return (
    <>
      <Switch label="Metronome" hint="Shows a beat under the melody while a line plays and while you speak" checked={s.metronome} onChange={(v) => set({ metronome: v })} />
      {s.metronome && (
        <>
          <Select label="Beat" value={s.metronomeBeat} onChange={(v) => set({ metronomeBeat: v === 'steady' ? 'steady' : 'kana' })}
            options={[{ value: 'kana', label: 'On each kana' }, { value: 'steady', label: 'Steady' }]} />
          <p className="quiet">{s.metronomeBeat === 'steady' ? 'An even beat at the usual pace of the line. Real speech is a little less regular.' : 'Follows the timing of the original speaker, kana by kana.'}</p>
          <Switch label="Tick out loud" hint="Best with headphones, or the microphone hears the ticks too" checked={s.metronomeSound} onChange={(v) => set({ metronomeSound: v })} />
          {s.metronomeSound && <Slider label="Volume of the ticks" min={0.05} max={1} step={0.05} value={s.metronomeVolume} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ metronomeVolume: v })} />}
        </>
      )}
    </>
  )
}
/** Shared by the Studio and the Settings page. */
export function LoopSetting() {
  const { settings: s, set } = useApp()
  return (
    <>
      <Select label="Loop a line" value={s.loopUntil} onChange={(v) => set({ loopUntil: v as LoopUntil })}
        options={[{ value: 'times', label: 'A number of times' }, { value: 'minutes', label: 'For some minutes' }, { value: 'stopped', label: 'Until I stop it' }]} />
      {s.loopUntil === 'times' && <Slider label="How often" min={1} max={100} step={1} value={s.loopTimes} format={(v) => plural(v, 'time')} onChange={(v) => set({ loopTimes: v })} />}
      {s.loopUntil === 'minutes' && <Slider label="How long" min={1} max={30} step={1} value={s.loopMinutes} format={(v) => plural(v, 'minute')} onChange={(v) => set({ loopMinutes: v })} />}
      <Slider label="Pause between rounds" min={0} max={5} step={0.25} value={s.loopPause} format={(v) => (v ? `${v} s` : 'None')} onChange={(v) => set({ loopPause: v })} />
      <Switch label="Fade the original out" hint="Quieter from round to round, until you say the line on your own" checked={s.loopFade} onChange={(v) => set({ loopFade: v })} />
      <Switch label="Start slow" hint="Begins at 70% of your speed and gets a little faster each time you match the line" checked={s.loopRamp} onChange={(v) => set({ loopRamp: v })} />
      <Switch label="Find my weak spots" hint="Afterwards, offers to loop the words you kept missing" checked={s.loopWeak} onChange={(v) => set({ loopWeak: v })} />
      <Switch label="Before and after" hint="Records you once before the loop and once after it, and shows how much it helped. The two takes are graded, but don’t count anywhere else" checked={s.loopCheck} onChange={(v) => set({ loopCheck: v })} />
      <Switch label="Hide the graph in some rounds" hint="After every two rounds comes one with only the text. You see its melody as soon as it is over" checked={s.loopHide} onChange={(v) => set({ loopHide: v })} />
      <Switch label="Check me the next day" hint="Lines you looped three times or more wait on the Review page. You say them again there, without the sound or the graph" checked={s.loopNextDay} onChange={(v) => set({ loopNextDay: v })} />
    </>
  )
}
function LoopLength() {
  const s = useApp((a) => a.settings)
  return (
    <Popover label="How long to loop" align="end" className="loop-length" button={<><Repeat1 size={18} aria-hidden />{loopLength(s)}</>}>
      {() => <div className="menu-form"><LoopSetting /></div>}
    </Popover>
  )
}
/** Shared by the playlist and the Settings page. */
export function PlaylistRounds() {
  const { settings: s, set } = useApp()
  return <Slider label="Rounds for each line" min={1} max={50} step={1} value={s.playlistRounds} format={(v) => plural(v, 'round')} onChange={(v) => set({ playlistRounds: v })} />
}
/** Shared by the Studio menu and the Settings page. */
export function BackingSetting() {
  const { settings: s, set } = useApp()
  return (
    <>
      <Switch label="Play the original while I’m recorded" hint="In “Listen, then repeat”, softly in the background. Wear headphones, or the microphone hears it too" checked={s.backing} onChange={(v) => set({ backing: v })} />
      {s.backing && <GuideVolume />}
    </>
  )
}
/** One volume for both ways of speaking with the original. */
export function GuideVolume() {
  const { settings: s, set } = useApp()
  return <Slider label="Original while I speak" min={0} max={1} step={0.05} value={s.guideVolume} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ guideVolume: v })} />
}
/** Shared by the Studio menu and the Settings page. */
export function LivePitchSetting() {
  const { settings: s, set } = useApp()
  return <Switch label="Show my pitch while the original plays" hint="Whenever you listen, without recording or grading. “Loop” always does this. Wear headphones, or the original is drawn as your voice" checked={s.livePitch} onChange={(v) => set({ livePitch: v })} />
}
/** Shared by the Studio menu and the Settings page. */
export function LiveFeedbackSetting() {
  const { settings: s, set } = useApp()
  return <Switch label="Light up kana as I speak" hint="In “Speak along” and “Loop”: gold when you follow the melody, pink with an arrow when you are too high or too low" checked={s.liveFeedback} onChange={(v) => set({ liveFeedback: v })} />
}

export function ViewMenu() {
  const { settings: s, set } = useApp()
  return (
    <Popover label="Show and hide" button={<Eye size={19} aria-hidden />} className="icon-btn" align="end">
      {() => (
        <div className="menu-form">
          <h3>With the line</h3>
          <Switch label="Furigana" checked={s.showFurigana} onChange={(v) => set({ showFurigana: v })} />
          <Switch label="Dictionary accent" hint="A line over the high kana, with a hook where the pitch drops, in the color of its pattern" checked={s.showAccent} onChange={(v) => set({ showAccent: v })} />
          <Switch label="Known words" hint="A line under the words you don’t know well yet" checked={s.knownWords} onChange={(v) => set({ knownWords: v })} />
          <Switch label="Romaji" checked={s.showRomaji} onChange={(v) => set({ showRomaji: v })} />
          <Switch label="IPA" hint="Phonetic script: how each sound is really said" checked={s.showIpa} onChange={(v) => set({ showIpa: v })} />
          <Switch label="Translation" checked={s.showTranslation} onChange={(v) => set({ showTranslation: v })} />
          <h3>While you practice</h3>
          {s.mode === 'loop' ? <LoopSetting /> : <LivePitchSetting />}
          {s.mode === 'shadow' && <BackingSetting />}
          <Switch label="Correct my pitch too" hint="After your own voice you hear it again with the original’s pitch, so you can tell what was off" checked={s.correctPitch} onChange={(v) => set({ correctPitch: v })} />
          <ByEarSwitch />
          {s.mode === 'shadow' && (
            <>
              <Select label="Play the original" value={String(s.repeatOriginal)} onChange={(v) => set({ repeatOriginal: +v })}
                options={[{ value: '0', label: 'Not first, I start' }, { value: '1', label: 'Once first' }, { value: '2', label: 'Twice first' }, { value: '3', label: 'Three times first' }]} />
              <CountdownSetting />
              <Switch label="Move on by itself" hint="Goes to the next line after a B or better" checked={s.autoAdvance} onChange={(v) => set({ autoAdvance: v })} />
            </>
          )}
          {s.mode === 'karaoke' && <GuideVolume />}
          {s.mode !== 'shadow' && <LiveFeedbackSetting />}
          <MetronomeSetting />
        </div>
      )}
    </Popover>
  )
}

export function MicControl() {
  const c = useController()
  const mic = useStudio((s) => s.mic)
  const chosen = useApp((s) => s.settings.micDeviceId)
  const set = useApp((s) => s.set)
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([])
  const load = () => engine.listMics().then(setMics, () => setMics([]))
  const bad = mic.status === 'problem'
  return (
    <Popover label={bad ? 'Microphone problem' : 'Microphone'} align="end" className={`mic-btn ${bad ? 'is-bad' : ''}`}
      button={<>{bad ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}{bad ? <span>No microphone</span> : <MicMeter session={mic.session} />}</>}>
      {() => <MicPanel mics={mics} load={load} chosen={chosen} onChoose={(id) => set({ micDeviceId: id || undefined })} problem={mic.problem ? MIC_HELP[mic.problem] : undefined} onRetry={() => c.reopenMic()} />}
    </Popover>
  )
}
function MicPanel({ mics, load, chosen, onChoose, problem, onRetry }: { mics: { deviceId: string; label: string }[]; load: () => void; chosen?: string; onChoose: (id: string) => void; problem?: string; onRetry: () => void }) {
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="menu-form">
      {problem && <p role="alert" className="mic-problem">{problem}</p>}
      <Select label="Microphone" value={chosen ?? ''} onChange={onChoose} options={[{ value: '', label: 'System default' }, ...mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label || 'Unnamed microphone' }))]} />
      {problem && <Button variant="solid" onClick={onRetry}>Try again</Button>}
      <Button variant="plain" onClick={() => useApp.getState().go({ name: 'settings', section: 'microphone' })}>Test and calibrate</Button>
    </div>
  )
}

export function Timeline() {
  const c = useController()
  const duration = useStudio((s) => s.item?.durationSec ?? 0)
  const cue = useStudio((s) => s.cues[s.index])
  const input = useRef<HTMLInputElement>(null)
  const now = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const paint = () => {
      const t = c.media.currentTime
      const el = input.current
      if (!el || el.matches(':active')) return
      el.value = String(t)
      el.style.setProperty('--fill', `${duration ? (t / duration) * 100 : 0}%`)
      el.setAttribute('aria-valuetext', clock(t))
      if (now.current) now.current.textContent = clock(t)
    }
    paint()
    const timer = setInterval(paint, 120)
    return () => clearInterval(timer)
  }, [c, duration])
  return (
    <div className="timeline">
      <span className="time" ref={now}>0:00</span>
      <div className="timeline-track">
        {cue && duration > 0 && <span className="timeline-line" aria-hidden style={{ left: `${(cue.start / duration) * 100}%`, width: `max(3px, ${((cue.end - cue.start) / duration) * 100}%)` }} />}
        <input ref={input} type="range" min={0} max={duration || 1} step={0.01} defaultValue={0} aria-label="Position"
          onKeyDown={(e) => { if (e.key.startsWith('Arrow')) e.preventDefault() }}
          onInput={(e) => {
            const t = +e.currentTarget.value
            e.currentTarget.style.setProperty('--fill', `${duration ? (t / duration) * 100 : 0}%`)
            if (now.current) now.current.textContent = clock(t)
            void c.scrub(t)
          }} />
      </div>
      <span className="time">{clock(duration)}</span>
    </div>
  )
}

export function Transport() {
  const c = useController()
  const { playing, phase, loop, index, advancing } = { playing: useStudio((s) => s.playing), phase: useStudio((s) => s.phase), loop: useStudio((s) => s.loop), index: useStudio((s) => s.index), advancing: useStudio((s) => s.advancing) }
  const count = useStudio((s) => s.cues.length)
  const mode = useApp((s) => s.settings.mode)
  const none = useStudio((s) => s.cuesState === 'none')
  const finding = useStudio((s) => s.finding)
  const counting = useStudio((s) => s.phase === 'ready' && s.countIn > 0)
  // Between two rounds of a loop, and with picked words, the player itself stands still.
  const rec = useStudio((s) => s.phase === 'loop' && s.comparing)
  const going = playing || phase === 'loop'
  const line = useWholeLine()
  const pick = useStudio((s) => s.pick)
  const part = useStudio((s) => s.take?.part)
  const words = pick && line?.text ? (pickCount(line.text, pick) > 1 ? 'Practice these words' : 'Practice this word') : null
  const busy = phase === 'scoring' || phase === 'finishing' || (phase === 'ready' && !counting)
  const [label, icon] =
    phase === 'recording' ? ['Stop', <Square key="i" size={17} fill="currentColor" aria-hidden />]
      : phase === 'listen' ? ['Skip to my turn', <Mic key="i" size={19} aria-hidden />]
        : phase === 'ready' ? [counting ? 'Start now' : 'Get ready', <Mic key="i" size={19} aria-hidden />]
          : phase === 'scoring' || phase === 'finishing' ? ['Grading', <Mic key="i" size={19} aria-hidden />]
            : phase === 'countin' ? ['Cancel', <Square key="i" size={17} fill="currentColor" aria-hidden />]
              : phase === 'loop' ? [rec ? 'Finish and compare' : 'Stop the loop', <Square key="i" size={17} fill="currentColor" aria-hidden />]
              : mode === 'loop' && (phase === 'idle' || phase === 'result') ? [!pick ? 'Loop this line' : words === 'Practice this word' ? 'Loop this word' : 'Loop these words', <Repeat key="i" size={19} aria-hidden />]
              : phase === 'karaoke' ? ['Finish', <Square key="i" size={17} fill="currentColor" aria-hidden />]
                : words ? [phase === 'result' && sameRange(part, pick) ? 'Try again' : words, <Mic key="i" size={19} aria-hidden />]
                : phase === 'result' ? [mode === 'karaoke' ? 'Speak along from here' : 'Try again', <Mic key="i" size={19} aria-hidden />]
                  : mode === 'karaoke' ? [phase === 'summary' ? 'Speak along again' : 'Start speaking along', <Mic key="i" size={19} aria-hidden />]
                    : ['Practice this line', <Mic key="i" size={19} aria-hidden />]
  return (
    <div className="transport">
      <div className="transport-side">
        <IconButton label="Previous line" shortcut="back" disabled={index <= 0} onClick={() => c.step(-1)}><ChevronLeft size={22} /></IconButton>
        <IconButton label={going ? 'Pause' : 'Play'} shortcut="play" className="play-btn" onClick={() => c.togglePlay()}>{going ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} />}</IconButton>
        <IconButton label="Next line" shortcut="forward" disabled={index >= count - 1} onClick={() => c.step(1)}><ChevronRight size={22} /></IconButton>
        <IconButton label={pick ? 'Loop the picked words' : 'Loop this line'} shortcut="loop" pressed={loop} disabled={!count} onClick={() => c.toggleLoop()}><Repeat size={18} /></IconButton>
        <Speed />
      </div>
      <div className="transport-main">
        {none
          ? <Button variant="solid" className="main-btn" disabled={finding} onClick={() => c.findPhrases()}>{finding ? 'Finding phrases' : 'Find phrases'}</Button>
          : <Button variant="voice" className="main-btn" shortcut="main" tip={label} disabled={busy || !count} onClick={() => c.main()}>{icon}{label}</Button>}
        {mode === 'loop' && !none && <LoopLength />}
        {phase === 'result' && mode === 'shadow' && index < count - 1 && (
          <Button variant="solid" className={`next-btn ${advancing ? 'is-advancing' : ''}`} shortcut="next" tip={advancing ? 'Starts by itself in a moment' : 'Next line'} onClick={() => c.nextAndPractise()}>Next line</Button>
        )}
      </div>
      <div className="transport-side transport-right"><Volume /><MicControl /></div>
    </div>
  )
}

export function FocusButton({ on, toggle }: { on: boolean; toggle: () => void }) {
  return <IconButton label={on ? 'Show video and lines' : 'Only the stage'} shortcut="focus" pressed={on} onClick={toggle}>{on ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</IconButton>
}
export function KeysButton({ open }: { open: () => void }) {
  return <IconButton label="Keyboard shortcuts" shortcut="list" onClick={open}><Keyboard size={19} /></IconButton>
}
