import { useEffect, useState } from 'react'
import { AudioLines, ChevronRight, Mic } from 'lucide-react'
import type { LessonAnswer } from '@shared/types'
import { Button, Progress } from '@/components/ui'
import { plural } from '@/lib/format'
import { LESSON_TEXT, isReal, lessonClips, makeRound, standing, type Lesson, type LessonBook, type Question } from '@/lib/lessons'
import { useApp } from '@/store/app'
import { loadBook } from './sound'
import { PatternKey } from './Pattern'
import { Round } from './Round'

export function LessonsPage() {
  const go = useApp((s) => s.go)
  const fail = useApp((s) => s.fail)
  const [book, setBook] = useState<LessonBook | null>(null)
  const [answers, setAnswers] = useState<LessonAnswer[]>([])
  const [round, setRound] = useState<{ lesson: Lesson; questions: Question[]; n: number } | null>(null)
  useEffect(() => {
    Promise.all([loadBook(), window.yokuyo.lessons.answers()]).then(([b, a]) => { setAnswers([...a]); setBook(b) }, fail)
  }, [fail])
  const start = (lesson: Lesson) => setRound({ lesson, questions: makeRound(lesson, book!, answers), n: Date.now() })
  const answered = (clip: string, right: boolean) => {
    window.yokuyo.lessons.save({ lesson: round!.lesson.id, clip, right }).then((a) => setAnswers((all) => [...all, a]), fail)
  }
  if (round && book) return <Round key={round.n} lesson={round.lesson} questions={round.questions} book={book} onAnswer={answered} onAgain={() => start(round.lesson)} onClose={() => setRound(null)} />
  return (
    <main className="page lessons-page">
      <h1>Train your ear</h1>
      <p className="page-lead">In Japanese, a word is said high in some places and low in others. Listen, and pick the melody you heard. A round has ten questions.</p>
      <ul className="lesson-list">
        {book?.lessons.map((l) => {
          const text = LESSON_TEXT[l.id]
          const real = lessonClips(l).every((id) => isReal(book.clips.get(id)!))
          const done = standing(l.id, answers)
          return (
            <li key={l.id}>
              <button type="button" className="lesson-open" onClick={() => start(l)}>
                <span className="lesson-text"><strong>{text?.title ?? l.id}</strong><span className="quiet">{text?.about}</span></span>
                <span className={`voice-kind ${real ? 'is-real' : ''}`}>{real ? <Mic size={15} aria-hidden /> : <AudioLines size={15} aria-hidden />}{real ? 'Real recordings' : 'Synthetic voice'}</span>
                <span className="lesson-score">
                  {done ? <><Progress value={done.share} label={`${text?.title}: right answers`} /><small>{Math.round(done.share * 100)}% of the last {done.count}</small></> : <small>Not tried yet</small>}
                </span>
                <ChevronRight size={20} aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      <section aria-labelledby="key-title">
        <h2 id="key-title">The four pitch patterns</h2>
        <p className="quiet">The colours are the same everywhere in Yokuyo.</p>
        <PatternKey />
      </section>
      <section className="say-link">
        <div><h2>Practise a sentence of your own</h2><p className="quiet">Type anything. A synthetic voice says it, and you match its pitch.</p></div>
        <Button onClick={() => go({ name: 'say' })}>Write a sentence</Button>
      </section>
      <p className="credits quiet">
        Real recordings: Kanji alive (CC BY 4.0) and WaniKani (CC BY-SA 4.0). Synthetic voice: VOICEVOX Nemo. Accents: Kanjium (CC BY-SA 4.0).
        {book && ` ${plural([...book.clips.values()].filter(isReal).length, 'real recording')} and ${[...book.clips.values()].filter((c) => !isReal(c)).length} synthetic ones.`}
      </p>
    </main>
  )
}
