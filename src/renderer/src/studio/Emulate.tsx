import { useState } from 'react'
import { UserRound } from 'lucide-react'
import { partOn } from '@shared/parts'
import type { MediaItem, VoiceMatch } from '@shared/types'
import { Button, Popover, Select, Switch } from '@/components/ui'
import { plural } from '@/lib/format'
import { channelOf, describeVoice, isEmulating, learnerHz, profileOf, sameChannel, shiftTo, speakerOf } from '@/lib/speakers'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'

/** Shared by the Studio menu, the Settings page and the Speakers page. */
export function HeightSetting() {
  const { settings: s, set } = useApp()
  return (
    <Select label="Height to aim for" value={s.emulateHeight} onChange={(v) => set({ emulateHeight: v === 'exact' ? 'exact' : 'auto' })}
      options={[{ value: 'auto', label: 'Automatic, an octave apart if needed' }, { value: 'exact', label: 'Always their real height' }]} />
  )
}

/** What the two heights mean for the learner, in one or two sentences. */
export function heightText(theirs: number, mine: number, how: 'auto' | 'exact', name = 'Their voice'): string {
  const hz = (v: number) => `${Math.round(v)} Hz`
  const shift = shiftTo(theirs, mine, how)
  const start = `${name} is around ${hz(theirs)}`
  if (shift === undefined) return `${start}. After your first take you will see how yours compares.`
  const both = mine ? `${start}, yours around ${hz(mine)}` : start
  if (!shift) return `${both}. You aim for the same height.`
  const n = Math.abs(shift) / 12
  return `${both}. You aim ${n === 1 ? 'an octave' : `${n} octaves`} ${shift < 0 ? 'below' : 'above'} them, around ${hz(theirs * 2 ** (shift / 12))}.`
}

/** Whose voice this is: someone the learner follows already, or somebody new. */
function WhoSpeaks({ item }: { item: MediaItem }) {
  const { speakers, items, fail, toast, go } = useApp()
  const speaker = speakerOf(speakers, item.id)
  const likely = sameChannel(speakers, items, item)
  const [who, setWho] = useState(likely?.id ?? 'new')
  const [name, setName] = useState(channelOf(item) ?? '')
  if (speaker) {
    const others = speaker.mediaIds.filter((id) => id !== item.id && items.some((m) => m.id === id)).length
    const leave = () => window.yokuyo.speakers.update(speaker.id, { mediaIds: speaker.mediaIds.filter((id) => id !== item.id) }).catch(fail)
    return (
      <div className="who">
        <p><b lang="ja">{speaker.name}</b><small>{others ? `Also in ${plural(others, 'other recording')}` : 'Your language parent in this recording'}</small></p>
        <div className="row"><Button onClick={() => go({ name: 'speakers' })}>See your progress</Button><Button variant="plain" onClick={leave}>Someone else speaks here</Button></div>
      </div>
    )
  }
  const known = speakers.find((s) => s.id === who)
  const follow = async () => {
    try {
      const s = known ? await window.yokuyo.speakers.update(known.id, { mediaIds: [...known.mediaIds, item.id] }) : await window.yokuyo.speakers.add(name, [item.id])
      toast(known ? `Added to ${s.name}` : `You now follow ${s.name}`, 'good')
    } catch (e) { fail(e) }
  }
  return (
    <form className="who" onSubmit={(e) => { e.preventDefault(); void follow() }}>
      <p><b>Is this your language parent?</b><small>Follow one speaker across several videos, and see how close you come to their voice.</small></p>
      {speakers.length > 0 && <Select label="Who speaks here" value={known ? who : 'new'} onChange={setWho} options={[...speakers.map((s) => ({ value: s.id, label: s.name })), { value: 'new', label: 'Someone new' }]} />}
      {!known && <label className="field"><span className="field-label">Their name</span><input type="text" lang="ja" value={name} maxLength={80} placeholder="Name of the speaker" onChange={(e) => setName(e.target.value)} /></label>}
      <Button type="submit" disabled={!known && !name.trim()}>{known ? 'Add this recording' : 'Follow this speaker'}</Button>
    </form>
  )
}

export function EmulateMenu() {
  const c = useController()
  const item = useStudio((s) => s.item)
  const voice = useStudio((s) => s.voice)
  const { settings: s, speakers, fail } = useApp()
  if (!item) return null
  const on = isEmulating(speakers, s, item.id)
  const speaker = speakerOf(speakers, item.id)
  const theirs = ((speaker && profileOf(speaker)) ?? voice)?.hz
  return (
    <Popover align="end" shortcut="emulate" label={on ? 'Emulating this voice' : 'Emulate this voice'} className={`btn btn-plain emulate-btn ${on ? 'is-on' : ''}`}
      button={<><UserRound size={18} aria-hidden /><span lang={speaker ? 'ja' : undefined}>{speaker?.name ?? 'Emulate'}</span></>}>
      {() => (
        <div className="menu-form">
          <Switch label="Emulate this voice" hint="Besides the melody, compares how high, how lively and how fast you speak with this speaker" checked={on} onChange={(v) => c.setEmulating(v).catch(fail)} />
          {on && <HeightSetting />}
          {on && theirs && <p className="quiet">{heightText(theirs, learnerHz(), s.emulateHeight)}</p>}
          {partOn(s, 'speakers') && <WhoSpeaks item={item} />}
        </div>
      )}
    </Popover>
  )
}

export function VoiceParts({ voice }: { voice: Omit<VoiceMatch, 'score' | 'shift'> }) {
  return (
    <ul className="voice-parts">
      {describeVoice(voice).map((p) => <li key={p.name} className={p.good ? 'is-good' : ''}><span>{p.name}</span><b>{p.text}</b></li>)}
    </ul>
  )
}
