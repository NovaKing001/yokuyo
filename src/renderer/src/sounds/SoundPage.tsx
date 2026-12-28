import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Button, IconButton } from '@/components/ui'
import { dialogOpen } from '@/lib/hooks'
import { SOUNDS, type Sound } from '@/lib/sounds'
import type { SoundClip } from './clips'
import { Mouth } from './Mouth'
import { SayPractice } from './SayPractice'
import { VowelPractice } from './VowelPractice'

interface Props { sound: Sound; clips: SoundClip[]; onAnswer: (clip: string, right: boolean) => void; onClose: () => void; onOpen: (id: string) => void; onLesson?: (id: 'stop' | 'n') => void }
const KEYS: Record<string, string> = { r: 'say', ' ': 'say', a: 'hear', k: 'kana', s: 'yours', n: 'next' }

export function SoundPage({ sound, clips, onAnswer, onClose, onOpen, onLesson }: Props) {
  const page = useRef<HTMLElement>(null)
  const { judge } = sound
  const i = SOUNDS.indexOf(sound), before = SOUNDS[(i + SOUNDS.length - 1) % SOUNDS.length], after = SOUNDS[(i + 1) % SOUNDS.length]
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (dialogOpen() || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).matches?.('button:focus-visible')) return
    const key = e.key.toLowerCase()
    if (key === 'escape') onClose()
    else if (key === 'arrowleft') onOpen(before.id)
    else if (key === 'arrowright') onOpen(after.id)
    else if (key === 'm') page.current?.querySelector<HTMLButtonElement>('.mouth-box [data-keys="M"]')?.click()
    else if (KEYS[key]) dispatchEvent(new Event(`yokuyo:${KEYS[key]}`))
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  return (
    <main className="page sound-page" ref={page}>
      <header className="round-head">
        <IconButton label="All sounds" keys="Esc" onClick={onClose}><ArrowLeft size={20} /></IconButton>
        <h1><span lang="ja">{sound.kana}</span> <span className="ipa">[{sound.ipa}]</span> <small>{sound.name}</small></h1>
        <IconButton label={`Previous: ${before.kana}`} keys="←" onClick={() => onOpen(before.id)}><ArrowLeft size={18} /></IconButton>
        <IconButton label={`Next: ${after.kana}`} keys="→" onClick={() => onOpen(after.id)}><ArrowRight size={18} /></IconButton>
      </header>
      <div className="sound-body">
        <Mouth sound={sound} />
        <div className="sound-work">
          <section>
            {sound.row.length > 1 && <p className="quiet" lang="ja">{sound.row}</p>}
            <ul className="sound-tips">{sound.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
          {judge && 'vowel' in judge && <section aria-label="Hold the vowel"><VowelPractice want={judge.vowel} onAnswer={(right) => onAnswer('hold', right)} /></section>}
          {clips.length > 0 && <section aria-label="In a word"><h2>In a word</h2><SayPractice clips={clips} silent={!!judge && 'vowel' in judge} target={judge && 'onset' in judge ? judge.onset : undefined} onAnswer={onAnswer} /></section>}
          {judge && 'lesson' in judge && onLesson && (
            <section className="say-link">
              <div><h2>Is it long enough?</h2><p className="quiet">Say pairs such as {judge.lesson === 'n' ? 'かじ and かんじ' : 'おと and おっと'}. Yokuyo measures how long your beats are.</p></div>
              <Button onClick={() => onLesson(judge.lesson)}>Practice the length</Button>
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
