import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { AudioLines, ChevronRight, Ear, Mic } from 'lucide-react'
import type { LessonAnswer } from '@shared/types'
import { Button, Progress, Segmented } from '@/components/ui'
import { plural } from '@/lib/format'
import { LESSON_TEXT, isReal, lessonClips, makePitchRound, makeRound, makeSayRound, sayId, standing, type Lesson, type LessonBook, type PitchPair, type Question, type SayPair } from '@/lib/lessons'
import { useApp } from '@/store/app'
import { loadBook } from './sound'
import { PatternKey } from './Pattern'
import { loadSoundClips, soundLesson, type SoundClip } from '@/sounds/clips'
import { later } from '@/lib/lazy'
import { usePart } from '@/lib/parts'
import { soundById } from '@/lib/sounds'

const Round = later(() => import('./Round'), 'Round')
const SayPitch = later(() => import('./SayPitch'), 'SayPitch')
const SayRound = later(() => import('./SayRound'), 'SayRound')
const SoundPage = later(() => import('@/sounds/SoundPage'), 'SoundPage')
const SoundsTab = later(() => import('@/sounds/SoundsTab'), 'SoundsTab')

type Tab = 'melody' | 'sounds'
/** Which tab was open last, for as long as the app runs. */
let lastTab: Tab = 'melody'

export function LessonsPage() {
  const go = useApp((s) => s.go)
  const fail = useApp((s) => s.fail)
  const [book, setBook] = useState<LessonBook | null>(null)
  const [answers, setAnswers] = useState<LessonAnswer[]>([])
  const [round, setRound] = useState<{ lesson: Lesson; questions: Question[]; n: number } | null>(null)
  const [saying, setSaying] = useState<{ lesson: Lesson; pairs: SayPair[]; n: number } | null>(null)
  const [pitching, setPitching] = useState<{ lesson: Lesson; pairs: PitchPair[]; n: number } | null>(null)
  const [picked, setTab] = useState<Tab>(lastTab)
  const melody = usePart('lessons')
  const sounds = usePart('sounds')
  const canType = usePart('say')
  const tab = !sounds ? 'melody' : !melody ? 'sounds' : picked
  const [sound, setSound] = useState<string | null>(null)
  const [words, setWords] = useState<SoundClip[]>([])
  useEffect(() => { lastTab = picked }, [picked])
  useEffect(() => { if (sounds) loadSoundClips().then(setWords, fail) }, [sounds, fail])
  useEffect(() => {
    Promise.all([loadBook(), window.yokuyo.lessons.answers()]).then(([b, a]) => { setAnswers([...a]); setBook(b) }, fail)
  }, [fail])
  const start = (lesson: Lesson) => setRound({ lesson, questions: makeRound(lesson, book!, answers), n: Date.now() })
  const say = (lesson: Lesson) => setSaying({ lesson, pairs: makeSayRound(lesson, book!, answers), n: Date.now() })
  const sayPitch = (lesson: Lesson) => setPitching({ lesson, pairs: makePitchRound(lesson, book!, answers), n: Date.now() })
  const answered = (clip: string, right: boolean, lesson = round!.lesson.id) => {
    window.yokuyo.lessons.save({ lesson, clip, right }).then((a) => setAnswers((all) => [...all, a]), fail)
  }
  if (saying) return <SayRound key={saying.n} lesson={saying.lesson} pairs={saying.pairs} onAnswer={(clip, right) => answered(clip, right, sayId(saying.lesson.id))} onAgain={() => say(saying.lesson)} onClose={() => setSaying(null)} />
  if (pitching) return <SayPitch key={pitching.n} lesson={pitching.lesson} pairs={pitching.pairs} onAnswer={(clip, right) => answered(clip, right, sayId(pitching.lesson.id))} onAgain={() => sayPitch(pitching.lesson)} onClose={() => setPitching(null)} />
  if (round && book) return <Round key={round.n} lesson={round.lesson} questions={round.questions} book={book} onAnswer={answered} onAgain={() => start(round.lesson)} onClose={() => setRound(null)} />
  if (sound) {
    const drill = (id: string) => book?.lessons.find((l) => l.id === id)
    return <SoundPage key={sound} sound={soundById(sound)} clips={words.filter((c) => c.sound === sound)} onOpen={setSound} onClose={() => setSound(null)}
      onAnswer={(clip, right) => answered(clip, right, soundLesson(sound))} onLesson={!melody ? undefined : (id) => { const l = drill(id); if (l) say(l) }} />
  }
  const part = (title: string, name: string, id: string, icon: ReactNode, open: () => void) => {
    const done = standing(id, answers)
    return <Button onClick={open} aria-label={`${title}: ${name}`}>{icon}{name}{done && <small>{Math.round(done.share * 100)}%</small>}</Button>
  }
  const tabs = melody && sounds && <Segmented label="What to practice" value={tab} onChange={setTab} options={[{ value: 'melody', label: 'Melody' }, { value: 'sounds', label: 'Sounds' }]} />
  if (tab === 'sounds') return <main className="page lessons-page sounds-tab"><header className="lessons-head"><h1>Make the sounds</h1>{tabs}</header><SoundsTab answers={answers} onOpen={setSound} /></main>
  return (
    <main className="page lessons-page">
      <header className="lessons-head"><h1>Train your ear</h1>{tabs}</header>
      <p className="page-lead">In Japanese, a word is said high in some places and low in others. Listen, and pick the melody you heard. With word pairs you can also say both words and see which one came across. A round has ten questions.</p>
      <ul className="lesson-list">
        {book?.lessons.filter((l) => !l.drills).map((l) => {
          const text = LESSON_TEXT[l.id]
          const real = lessonClips(l).every((id) => isReal(book.clips.get(id)!))
          const done = standing(l.id, answers)
          const kind = <span className={`voice-kind ${real ? 'is-real' : ''}`}>{real ? <Mic size={15} aria-hidden /> : <AudioLines size={15} aria-hidden />}{real ? 'Real recordings' : 'Synthetic voice'}</span>
          if (l.pairs) return (
            <li key={l.id} className="lesson-two">
              <span className="lesson-text"><strong>{text.title}</strong><span className="quiet">{text.about}</span></span>
              {kind}
              <span className="lesson-parts">{part(text.title, 'Listen', l.id, <Ear size={16} aria-hidden />, () => start(l))}{part(text.title, 'Say', sayId(l.id), <Mic size={16} aria-hidden />, () => sayPitch(l))}</span>
            </li>
          )
          return (
            <li key={l.id}>
              <button type="button" className="lesson-open" onClick={() => start(l)}>
                <span className="lesson-text"><strong>{text?.title ?? l.id}</strong><span className="quiet">{text?.about}</span></span>
                {kind}
                <span className="lesson-score">
                  {done ? <><Progress value={done.share} label={`${text?.title}: right answers`} /><small>{Math.round(done.share * 100)}% of the last {done.count}</small></> : <small>Not tried yet</small>}
                </span>
                <ChevronRight size={20} aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      <section aria-labelledby="beats-title">
        <h2 id="beats-title">Long or short?</h2>
        <p className="page-lead">Some words differ only in length. Pick the word you hear, or say both words and see how long your beats are.</p>
        <ul className="lesson-list">
          {book?.lessons.filter((l) => l.drills).map((l) => {
            const real = lessonClips(l).every((id) => isReal(book.clips.get(id)!))
            const text = LESSON_TEXT[l.id]
            return (
              <li key={l.id} className="lesson-two">
                <span className="lesson-text"><strong>{text.title}</strong><span className="quiet">{text.about}</span></span>
                <span className={`voice-kind ${real ? 'is-real' : ''}`}>{real ? <Mic size={15} aria-hidden /> : <AudioLines size={15} aria-hidden />}{real ? 'Real recordings' : 'Synthetic voice'}</span>
                <span className="lesson-parts">{part(text.title, 'Listen', l.id, <Ear size={16} aria-hidden />, () => start(l))}{part(text.title, 'Say', sayId(l.id), <Mic size={16} aria-hidden />, () => say(l))}</span>
              </li>
            )
          })}
        </ul>
      </section>
      <section aria-labelledby="key-title">
        <h2 id="key-title">The four pitch patterns</h2>
        <p className="quiet">The colors are the same everywhere in Yokuyo.</p>
        <PatternKey />
      </section>
      {canType && <section className="say-link">
        <div><h2>Practice a sentence of your own</h2><p className="quiet">Type anything. A synthetic voice says it, and you match its pitch.</p></div>
        <Button onClick={() => go({ name: 'say' })}>Write a sentence</Button>
      </section>}
      <p className="credits quiet">
        Real recordings: Kanji alive (CC BY 4.0) and WaniKani (CC BY-SA 4.0). Synthetic voice: VOICEVOX Nemo. Accents: Kanjium (CC BY-SA 4.0).
        {book && ` ${plural([...book.clips.values()].filter(isReal).length, 'real recording')} and ${[...book.clips.values()].filter((c) => !isReal(c)).length} synthetic ones.`}
      </p>
    </main>
  )
}
