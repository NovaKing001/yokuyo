import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Check, CircleHelp, Eye, Mic, Square, Volume2, X } from 'lucide-react'
import type { DictWord, Recording, WordAnswer } from '@shared/types'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton } from '@/components/ui'
import { wordPattern } from '@/dictionary/words'
import { recordWord } from '@/lessons/listen'
import { Pattern } from '@/lessons/Pattern'
import { hush, playTake } from '@/lessons/sound'
import { TwoMelodies } from '@/lessons/TwoMelodies'
import { engine, useAwake } from '@/lib/engine'
import { answerFor, heldText, judged, settle } from '@/lib/inlines'
import { MIC_HELP, micProblem } from '@/lib/mic'
import { patternOf } from '@/lib/patterns'
import { useShortcuts } from '@/lib/shortcuts'
import { VoiceSetup } from '@/say/VoiceSetup'
import { useMic } from '@/sounds/useMic'
import { useApp, type Route } from '@/store/app'
import { sentenceSteps, SENTENCES, wordSteps, type Step } from './find'
import { AnswerMark, placeName } from './LastTry'
import { saveTry } from './tries'

type Phase = 'idle' | 'original' | 'waiting' | 'hearing' | 'thinking' | 'yours'
interface Said { take: Recording; heights: number[]; answer: WordAnswer; heard?: number }

const Ja = ({ children }: { children: ReactNode }) => <span lang="ja">{children}</span>
const after = (kana: string[], fall: number) => <>after <Ja>{kana[fall - 1]}</Ja></>

/** What the voice should do in this place. */
function wanted({ kana, own, accent, where }: Step): ReactNode {
  if (!accent) return where === 'alone' && own === 1 ? 'It is low here' : 'It rises and stays up'
  if (accent === own && kana.length === own) return own === 1 ? 'It is high' : 'It stays up here, and falls only on what follows'
  return <>It falls {after(kana, accent)}</>
}
/** Why there is no answer, or what an answer leaves open. */
function limits(step: Step, now: Said): ReactNode {
  const n = judged(step.own, step.kana.length)
  if (now.answer === 'none') {
    if (step.own === 1 && !n) return 'One kana by itself has no melody to judge.'
    if (!n) return 'Yokuyo can judge the accent of 2 to 4 kana, and this is longer. Compare the two lines, and listen to both.'
    return 'The speaker’s own accent can’t be read clearly here, so yours is not judged against it. Compare the two lines, and listen to both.'
  }
  if (now.answer === 'unsure' && step.where === 'sentence') return 'Compare the two lines, and listen to both.'
  if (step.kana.length > n && !step.accent !== (step.accent === step.own)) return <>Only <Ja>{step.kana.slice(0, n).join('')}</Ja> is judged. Whether you drop on <Ja>{step.kana[n]}</Ja> is not.</>
  if (step.kana.length === step.own && (!step.accent || step.accent === step.own) && step.where === 'alone') return <>Without a particle, a word that never falls and one that falls after its last kana sound the same. <Ja>が</Ja> tells them apart.</>
  return null
}

/** The sentence with the word in it marked. */
function Sentence({ step: { text, line, place } }: { step: Step }) {
  if (!line || !place) return <>{text}</>
  const part = (a: number, b: number) => line.tokens.slice(a, b).map((t) => t.surface).join('')
  return <>{part(0, place.from)}<mark>{part(place.from, place.to + 1)}</mark>{part(place.to + 1, line.tokens.length)}</>
}

/** Says a word alone, with が and in sentences, and shows whether its accent holds. */
export function SentencesPage({ word, back }: { word: DictWord; back: Route }) {
  const [round, setRound] = useState(0)
  const go = useApp((s) => s.go)
  return <Round key={`${word.word}|${word.kana}|${round}`} word={word} onAgain={() => setRound(round + 1)} onClose={() => go(back)} />
}

function Round({ word, onAgain, onClose }: { word: DictWord; onAgain: () => void; onClose: () => void }) {
  useAwake()
  const fail = useApp((s) => s.fail)
  const voice = useApp((s) => s.voice)
  const { open, close, noise } = useMic()
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [looking, setLooking] = useState(true)
  const [at, setAt] = useState(0)
  const [phase, setPhase] = useState<Phase>('idle')
  const [said, setSaid] = useState<Record<string, Said[]>>({})
  const [note, setNote] = useState<ReactNode>(null)
  const stop = useRef<AbortController | null>(null)
  const step = steps?.[at]
  const mine = step && said[step.id]
  const now = mine?.[mine.length - 1]
  const busy = phase === 'waiting' || phase === 'hearing'
  const ended = !!steps && !looking && at >= steps.length
  // Nothing plays into a recording.
  const deaf = useRef(false)
  deaf.current = busy || phase === 'thinking'

  useEffect(() => () => { stop.current?.abort(); hush() }, [])
  useEffect(() => {
    const cancel = new AbortController()
    const live = () => !cancel.signal.aborted
    void (async () => {
      try {
        if (!useApp.getState().voice) await useApp.getState().refreshVoice()
        const first = await wordSteps(word)
        if (!live()) return
        setSteps(first)
        const more = await sentenceSteps(word, cancel.signal)
        if (live()) setSteps([...first, ...more])
      } catch (e) { if (live()) { fail(e); setSteps((s) => s ?? []) } } finally { if (live()) setLooking(false) }
    })()
    return () => cancel.abort()
  }, [word, fail])

  const during = useCallback((p: Phase, sound: () => Promise<void>) => {
    if (deaf.current) return
    setPhase(p)
    sound().catch(fail).finally(() => setPhase((x) => (x === p ? 'idle' : x)))
  }, [fail])
  const hear = useCallback((s: Step) => { if (s.hear) during('original', s.hear) }, [during])
  useEffect(() => {
    if (!step) return
    const t = setTimeout(() => hear(step), 350)
    return () => clearTimeout(t)
  }, [step, hear])

  const record = async () => {
    if (!step) return
    if (busy) return stop.current?.abort()
    if (phase === 'thinking') return
    hush()
    setNote(null)
    const cancel = (stop.current = new AbortController())
    const current = () => stop.current === cancel
    try {
      setPhase('waiting')
      const mic = await open()
      if (!mic || cancel.signal.aborted) { if (current()) setPhase('idle'); return }
      const take = await recordWord(mic, noise.current, step.sec, { signal: cancel.signal, onVoice: () => { if (current()) setPhase('hearing') } })
      if (!current()) return
      if (cancel.signal.aborted && !take) return setPhase('idle')
      setPhase('thinking')
      const { line, place } = step
      const melody = take && await engine.measureMelody(take, step.kana, line && place && { line, from: place.mora })
      // The next one was asked for while this one was being measured.
      if (!current()) return
      setPhase('idle')
      if (!take || !melody) return setNote('No voice was heard. Speak after “Speak now” appears.')
      if (!melody.fits) return setNote(line ? 'That didn’t sound like this sentence. Say all of it once more, a little more clearly.' : <>That didn’t sound like <Ja>{step.kana.join('')}</Ja>. Say it once more, a little more clearly.</>)
      const answer = step.original ? answerFor(step.where, melody.heights, step.original, step.accent, step.own, step.kana.length, step.source === 'voice') : { answer: 'none' as const }
      setSaid((all) => ({ ...all, [step.id]: [...(all[step.id] ?? []), { take, heights: melody.heights, ...answer }] }))
    } catch (e) {
      close()
      if (!current()) return
      setPhase('idle')
      setNote(MIC_HELP[micProblem(e)])
    }
  }
  const hearMine = () => { if (now) during('yours', () => playTake(now.take)) }
  const next = () => { stop.current?.abort(); stop.current = null; hush(); setNote(null); setPhase('idle'); setAt(at + 1) }

  const results = useMemo(() => (steps ?? []).flatMap((s) => { const r = settle(said[s.id] ?? []); return r ? [{ step: s, ...r }] : [] }), [steps, said])
  const saved = useRef(false)
  useEffect(() => {
    if (!ended || saved.current || !results.length) return
    saved.current = true
    saveTry({
      word: word.word, kana: word.kana, accent: word.accents[0],
      results: results.map(({ step: s, answer, heard, later }) => ({ where: s.where, answer, ...(heard === undefined ? {} : { heard }), ...(later ? { later } : {}), ...(s.where === 'sentence' ? { text: s.text } : {}) })),
    }).catch(fail)
  }, [ended, results, word, fail])

  useShortcuts('speak', {
    stop: () => { if (busy) stop.current?.abort(); else onClose() },
    play: () => { if (step) void record() }, main: () => { if (step) void record() },
    original: () => { if (step) hear(step) }, yours: hearMine,
    next: () => { if (step) next() }, goOn: () => (step && now ? next() : false),
  })

  const head = (
    <header className="round-head">
      <IconButton label="Back" shortcut="stop" onClick={onClose}><ArrowLeft size={20} /></IconButton>
      <h1><Ja>{word.word}</Ja> in different places</h1>
      <ol className="round-dots" aria-label={steps ? `Place ${Math.min(at + 1, steps.length)} of ${steps.length}` : undefined}>
        {steps?.map((s, i) => { const r = results.find((x) => x.step === s)?.answer; return <li key={s.id} className={r === 'right' ? 'is-right' : r === 'wrong' ? 'is-wrong' : i === at ? 'is-now' : ''} /> })}
      </ol>
    </header>
  )
  const sentences = steps?.filter((s) => s.where === 'sentence').length ?? 0
  const ready = !!voice?.ok && voice.installed
  /** What there was no recording of, and what would help. */
  const missing = !looking && steps && (sentences < SENTENCES || steps.some((s) => s.source === 'none')) && (
    <section className="tries-missing">
      <h2>What is missing</h2>
      {sentences < SENTENCES && <p>{sentences ? <>There {sentences === 1 ? 'is only one sentence' : `are only ${sentences} sentences`} with <Ja>{word.word}</Ja> to practice.</> : <>There is no sentence with <Ja>{word.word}</Ja> to practice.</>} More come by themselves as you add videos with Japanese subtitles in which somebody says it.</p>}
      {steps.some((s) => s.source === 'none') && <p>There is no recording of the word {steps.filter((s) => s.source === 'none').length > 1 ? <>alone or with <Ja>が</Ja></> : steps.some((s) => s.source === 'none' && s.where === 'particle') ? <>with <Ja>が</Ja></> : 'alone'}, so you could not hear it there.</p>}
      {voice?.ok && !ready && <><p>The synthetic voice can say the word and the sentences for you.</p><VoiceSetup /></>}
    </section>
  )

  if (ended) {
    const skipped = steps.length - results.length
    return (
      <main className="page round">
        {head}
        <section className="round-end tries-end">
          <h2 role="status">{results.length ? heldText(results.map((r) => ({ where: r.step.where, answer: r.answer }))) : 'Nothing was said this time.'}</h2>
          {results.length > 0 && (
            <ul className="tries">
              {results.map(({ step: s, answer, heard, later }) => (
                <li key={s.id}>
                  <span className="quiet">{placeName(s)}</span>
                  <span lang="ja" className="tries-text"><Sentence step={s} /></span>
                  <AnswerMark answer={answer} />
                  <span className="tries-about">{answer === 'wrong' ? <>{heard ? <>You dropped {after(s.kana, heard)}.</> : 'Your voice stayed up.'} {wanted(s)}.{later && ' Right on a later try.'}</> : <>{wanted(s)}.</>}</span>
                </li>
              ))}
            </ul>
          )}
          {results.length > 0 && <p className="quiet">The first clear answer counts. {skipped > 0 && `${skipped === 1 ? 'One place was' : `${skipped} places were`} skipped. `}In sentences the voice falls less, so Yokuyo often can’t be sure there, and then it says so.</p>}
          <div className="row"><Button variant="solid" data-autofocus onClick={onAgain}>Again</Button><Button onClick={onClose}>Back</Button></div>
        </section>
        {missing}
      </main>
    )
  }
  if (!step) return <main className="page round" aria-busy="true">{head}<p className="quiet" role="status">{steps ? <>Looking for sentences with <Ja>{word.word}</Ja> in your library</> : 'Getting the word ready'}</p></main>

  const pattern = patternOf(step.accent, step.own)
  const last = !looking && at + 1 >= steps!.length
  const why = now && limits(step, now)
  const other = now?.answer === 'wrong' && step.where !== 'sentence' && word.accents.slice(1).some((a) => (a >= judged(step.own, step.kana.length) ? 0 : a) === now.heard)
  return (
    <main className="page round">
      {head}
      <section className="say-word">
        <p className="say-kind quiet">{step.where === 'alone' ? 'The word alone' : step.where === 'particle' ? <>With <Ja>が</Ja></> : 'In a sentence'}</p>
        <p className={step.line ? 'tries-line' : 'review-big'} lang="ja">{step.line ? <Sentence step={step} /> : <><strong>{step.text}</strong>{step.text !== step.kana.join('') && <span>{step.kana.join('')}</span>}</>}</p>
        {step.meaning && <p className="quiet">{step.meaning}</p>}
        <p className="say-melody"><PatternName id={step.line ? pattern : wordPattern(word)} /><span>{wanted(step)}</span></p>
        {step.source === 'none' ? <><Pattern kana={step.kana} accent={step.accent} id={pattern} /><p className="quiet">There is no recording of this to hear. Say it as it is drawn here.</p></> : <p className="quiet tries-from">{step.from}</p>}
        <div className="row">
          {step.hear && <Button variant="plain" shortcut="original" data-on={phase === 'original'} tip="Hear it again" onClick={() => hear(step)}><Volume2 size={17} aria-hidden />Hear it</Button>}
          <Button variant="voice" className="main-btn" shortcut="main" tip={busy ? 'Stop' : step.line ? 'Say the sentence' : 'Say the word'} disabled={phase === 'thinking'} onClick={() => void record()}>{busy ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{phase === 'waiting' ? 'Speak now' : phase === 'hearing' ? 'Recording' : phase === 'thinking' ? 'Measuring' : now ? 'Try again' : 'Say it'}</Button>
          <Button variant={now ? 'solid' : 'plain'} shortcut="next" onClick={next}>{now ? (last ? 'Finish' : 'Next') : 'Skip'}</Button>
        </div>
      </section>
      <section className="say-answer" role="status">
        {note && <p>{note}</p>}
        {now && !note && (
          <>
            <p className={`say-verdict is-${now.answer === 'right' ? 'right' : now.answer === 'wrong' ? 'wrong' : 'between'}`}>
              {now.answer === 'right' ? <><Check size={22} aria-hidden /><span>Right accent</span></>
                : now.answer === 'wrong' ? <><X size={22} aria-hidden /><span>Different: {now.heard ? <>you dropped {after(step.kana, now.heard)}</> : 'your voice stayed up'}</span></>
                  : now.answer === 'unsure' ? <><CircleHelp size={22} aria-hidden /><span>Not clear enough to judge</span></>
                    : <><Eye size={22} aria-hidden /><span>Not judged here</span></>}
            </p>
            {other && <p>Some people say the word this way too, but it is not the accent you are practicing.</p>}
            {why && <p className="tries-why">{why}</p>}
            {step.original && <TwoMelodies kana={step.kana} original={step.original} yours={now.heights} id={pattern} name={step.source === 'none' ? 'Average of many words' : undefined} />}
            <div className="row"><Button variant="plain" shortcut="yours" data-on={phase === 'yours'} onClick={hearMine}><Mic size={16} aria-hidden />Hear yours</Button><small className="quiet">Only the pitch of <Ja>{step.kana.join('')}</Ja> is looked at.</small></div>
          </>
        )}
      </section>
    </main>
  )
}
