import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Volume2, X } from 'lucide-react'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton } from '@/components/ui'
import type { ShortcutId } from '@shared/shortcuts'
import { keyName, useShortcutKeys, useShortcuts } from '@/lib/shortcuts'
import { LESSON_TEXT, SOURCE_TEXT, accentPattern, clipPattern, extraKana, patternName, type Choice, type Clip, type Lesson, type LessonBook, type Question } from '@/lib/lessons'
import { useApp } from '@/store/app'
import { Measured, Pattern } from './Pattern'
import { Beats } from './Beats'
import { hush, play } from './sound'

interface Props {
  lesson: Lesson
  questions: Question[]
  book: LessonBook
  onAnswer: (clip: string, right: boolean) => void
  onAgain: () => void
  onClose: () => void
}

function praise(right: number, of: number): string {
  if (right === of) return 'Every one right'
  if (right >= of * 0.8) return 'Your ear is catching it'
  if (right >= of * 0.6) return 'Getting there'
  return 'This takes a while. Listen again to the ones below'
}

export function Round({ lesson, questions, book, onAnswer, onAgain, onClose }: Props) {
  const fail = useApp((s) => s.fail)
  const [at, setAt] = useState(0)
  const [picks, setPicks] = useState<number[]>([])
  const [playing, setPlaying] = useState<string | null>(null)
  const q: Question | undefined = questions[at]
  const pick = picks[at]
  const answered = pick !== undefined
  const next = useRef<HTMLButtonElement>(null)

  const hear = useCallback((c: Clip) => {
    setPlaying(c.id)
    play(c).catch(fail).finally(() => setPlaying((p) => (p === c.id ? null : p)))
  }, [fail])
  useEffect(() => {
    if (!q) return
    const t = setTimeout(() => hear(q.clip), 350)
    return () => clearTimeout(t)
  }, [q, hear])
  useEffect(() => hush, [])
  useEffect(() => { if (answered) next.current?.focus({ preventScroll: true }) }, [answered])

  const choose = (i: number) => {
    if (!q || answered || !q.choices[i]) return
    setPicks([...picks, i])
    onAnswer(q.clip.id, i === q.answer)
  }
  const other = (c: Choice): Clip | undefined => {
    const all = c.clips.map((id) => book.clips.get(id)!)
    // the same speaker, or at least the same kind of recording, makes the closest comparison
    return all.find((x) => x.source === q!.clip.source && x.kana.join() === q!.clip.kana.join()) ?? all.find((x) => x.source === q!.clip.source) ?? all[0]
  }
  const go = () => { hush(); setAt(at + 1) }

  const answer = (i: number) => () => {
    const c = q?.choices[i]
    if (!c) return
    if (!answered) return choose(i)
    const clip = i === q.answer ? q.clip : other(c)
    if (clip) hear(clip)
  }
  const again = () => (q ? hear(q.clip) : false)
  useShortcuts('listen', {
    stop: onClose, play: again, main: again, goOn: () => (q && answered ? go() : false),
    answer1: answer(0), answer2: answer(1), answer3: answer(2), answer4: answer(3),
  }, { overButtons: true })
  const keysNow = useShortcutKeys()
  const answerKey = (i: number) => keysNow[`answer${i + 1}` as ShortcutId]?.[0]

  const title = LESSON_TEXT[lesson.id]?.title ?? lesson.id
  const head = (
    <header className="round-head">
      <IconButton label="Back to the lessons" shortcut="stop" onClick={onClose}><ArrowLeft size={20} /></IconButton>
      <h1>{title}</h1>
      <ol className="round-dots" aria-label={`Question ${Math.min(at + 1, questions.length)} of ${questions.length}`}>
        {questions.map((x, i) => <li key={i} className={picks[i] === undefined ? (i === at ? 'is-now' : '') : picks[i] === x.answer ? 'is-right' : 'is-wrong'} />)}
      </ol>
    </header>
  )

  if (!q) {
    const right = picks.filter((p, i) => p === questions[i].answer).length
    const missed = questions.filter((x, i) => picks[i] !== x.answer)
    return (
      <main className="page round">
        {head}
        <section className="round-end">
          <p className="round-total"><b>{right}</b> of {questions.length}</p>
          <p>{praise(right, questions.length)}.</p>
          <div className="row"><Button variant="solid" data-autofocus onClick={onAgain}>Another round</Button><Button onClick={onClose}>All lessons</Button></div>
          {missed.length > 0 && (
            <>
              <h2>Listen again</h2>
              <ul className="missed">
                {missed.map(({ clip }) => (
                  <li key={clip.id}>
                    <IconButton label={`Play ${clip.word}`} aria-disabled={playing === clip.id} onClick={() => hear(clip)}><Volume2 size={20} /></IconButton>
                    {lesson.drills ? <span className="choice-kana" lang="ja">{clip.kana.join('')}</span> : <Pattern kana={clip.kana} accent={clip.accent} id={clipPattern(clip)} />}
                    <span><strong lang="ja">{clip.word}{clip.particle && 'が'}</strong><span className="quiet">{clip.meaning}</span></span>
                    {!lesson.drills && <PatternName id={clipPattern(clip)} />}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </main>
    )
  }

  const right = pick === q.answer
  const words = q.choices[0].word !== undefined
  // Sound pairs differ in their kana, not in their melody.
  const sound = q.choices[q.answer].kana && q.choices[q.answer]
  const compared = sound && q.choices.map((c, i) => (i === q.answer ? q.clip : other(c) ?? book.clips.get(c.clips[0])!))
  return (
    <main className="page round">
      {head}
      <section className="round-ask">
        <button type="button" className={`big-play ${playing === q.clip.id ? 'is-on' : ''}`} aria-label="Play it again" data-tip="Play it again" data-shortcut="play" onClick={() => hear(q.clip)}><Volume2 size={40} /></button>
        <p className="round-prompt" role="status">
          {!answered ? (words ? 'Which word did you hear?' : 'Which melody did you hear?')
            : sound ? <>{right ? <Check size={22} aria-hidden /> : <X size={22} aria-hidden />}{right ? 'Yes: ' : 'It was “'}{sound.name!.toLowerCase()}{!right && '”'}</>
            : right ? <><Check size={22} aria-hidden />Yes: {patternName(q.clip.accent, q.clip.kana, q.clip.particle).toLowerCase()}</>
              : <><X size={22} aria-hidden />It was “{patternName(q.clip.accent, q.clip.kana, q.clip.particle).toLowerCase()}”</>}
        </p>
        <div className="choices">
          {q.choices.map((c, i) => {
            const state = !answered ? '' : i === q.answer ? 'is-right' : i === pick ? 'is-wrong' : 'is-rest'
            const compare = answered ? (i === q.answer ? q.clip : other(c)) : undefined
            return (
              <button key={i} type="button" className={`choice ${state}`} disabled={answered && !compare} onClick={() => (answered ? hear(compare!) : choose(i))}
                aria-label={`${c.word ? `${c.word}, ${c.meaning}. ` : ''}${c.name ?? patternName(c.accent, q.clip.kana, q.clip.particle)}`}>
                {answerKey(i) && <kbd>{keyName(answerKey(i)!)}</kbd>}
                {c.word && <span className="choice-word"><strong lang="ja">{c.word}{q.clip.particle && 'が'}</strong><span>{c.meaning}</span></span>}
                {c.kana ? <span className="choice-kana" lang="ja">{c.kana.map((k, j) => <span key={j} className={c === q.choices[1] && j === extraKana(q.choices[0].kana!, c.kana!) ? 'is-extra' : ''}>{k}</span>)}</span>
                  : <Pattern kana={q.clip.kana} accent={c.accent} id={accentPattern(c.accent, q.clip.kana, q.clip.particle)} />}
                <span className="choice-name">{!c.kana && <PatternName id={accentPattern(c.accent, q.clip.kana, q.clip.particle)} />}<span>{c.kana ? <>{answered && <Volume2 size={15} aria-hidden />}{answered ? 'Listen' : c.name}</> : answered && compare ? <><Volume2 size={15} aria-hidden />{i === q.answer || compare.kana.join() === q.clip.kana.join() ? 'Listen' : <>Compare with <span lang="ja">{compare.word}</span></>}</> : patternName(c.accent, q.clip.kana, q.clip.particle)}</span></span>
              </button>
            )
          })}
        </div>
      </section>
      <section className="round-answer" aria-hidden={!answered}>
        {answered && (
          <>
            {compared ? <Beats kind={q.kind!} extra={extraKana(q.choices[0].kana!, q.choices[1].kana!)} rows={compared.map((c, i) => ({ name: c.word, kana: c.kana, sec: c.times.map(([a, b]) => b - a), long: i === 1, on: i === q.answer }))} />
              : <Measured clip={q.clip} />}
            <div className="round-word">
              <strong lang="ja">{q.clip.word}{q.clip.particle && 'が'}</strong>
              <span>{q.clip.meaning}</span>
              {!sound && <PatternName id={clipPattern(q.clip)} />}
              <small className="quiet">{SOURCE_TEXT[q.clip.source]}</small>
              <button ref={next} type="button" className="btn btn-solid" onClick={go}>{at + 1 < questions.length ? 'Next' : 'See how it went'}{keysNow.goOn[0] && <kbd aria-hidden>{keyName(keysNow.goOn[0])}</kbd>}</button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
