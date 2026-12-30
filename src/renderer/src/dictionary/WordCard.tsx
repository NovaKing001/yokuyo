import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ImagePlus, AudioLines, BookmarkCheck, BookmarkPlus, MessagesSquare, PenLine, Volume2 } from 'lucide-react'
import type { DictWord } from '@shared/types'
import { PatternName } from '@/components/PatternName'
import { Button } from '@/components/ui'
import { engine } from '@/lib/engine'
import { SOURCE_TEXT, type Clip } from '@/lib/lessons'
import { usePart } from '@/lib/parts'
import { Pattern } from '@/lessons/Pattern'
import { play } from '@/lessons/sound'
import { saveWord, unsaveWord, useSaved } from '@/review/due'
import { VoiceSetup } from '@/say/VoiceSetup'
import { LastTry } from '@/sentences/LastTry'
import { tryWord } from '@/sentences/tries'
import { useApp } from '@/store/app'
import { KnownPicker } from '@/known/KnownPicker'
import { voiceStyle } from '@shared/voices'
import { PicturePanel, type PictureStep } from '@/pictures/PicturePanel'
import { hasDrawing } from '@shared/pictures'
import { useAutoPicture, usePicture, useTakesPictures } from '@/pictures/store'
import { WebPicker, type Picking } from '@/pictures/WebPicker'
import { WordImage, pictureUrl } from '@/pictures/WordImage'
import { DefineDialog } from './Define'
import { Definitions } from './Definitions'
import { KanaMarks } from './KanaMarks'
import { englishPlace, hasAccent, useGlosses, useOwn, writtenOf } from './own'
import { cardOfWord, describeAccent, hearOnline, hearSynthetic, recordingOf, spoken, takesGa, wordIpa, wordKey, wordPattern } from './words'

interface Props {
  word: DictWord
  others: DictWord[]
  sure?: boolean
  /** the text has it in kana, and may mean something else, so only the kana get a status */
  guess?: boolean
  onOpen: (w: DictWord) => void
  /** follows a link inside a definition */
  onLook: (word: string) => void
  /** how the word stands in the subtitle it was opened from */
  children?: ReactNode
  /** how it stands in the subtitle, in its dictionary form */
  form?: string
  /** saves the word where it was found, in place of the synthetic voice */
  save?: { card: string; run: () => Promise<void> }
}
/** Everything about one word: the same on the dictionary page and over a subtitle. */
export function WordCard({ word, others, sure = true, onOpen, onLook, children, save, form, guess }: Props) {
  const { voice, refreshVoice, fail, toast, settings, dictionaries } = useApp()
  const [clip, setClip] = useState<Clip | null>(null)
  const [playing, setPlaying] = useState<'real' | 'voice' | null>(null)
  const [saving, setSaving] = useState(false)
  const [setup, setSetup] = useState(false)
  const key = wordKey(word)
  const ga = takesGa(word)
  const sayable = hasAccent(word)
  const pattern = sayable ? wordPattern(word) : undefined
  const own = useOwn(word)
  const [writing, setWriting] = useState(false)
  const written = writtenOf(own, word.word)
  const gloss = useGlosses(others)
  const ready = !!voice?.ok && voice.installed
  const card = save?.card ?? cardOfWord(word)
  const saved = useSaved(card)
  const review = usePart('review')

  useEffect(() => { if (!voice) void refreshVoice() }, [voice, refreshVoice])
  useEffect(() => {
    let live = true
    setClip(null)
    setSetup(false)
    if (hasAccent(word)) recordingOf(word).then((c) => { if (live) setClip(c) }, () => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const hear = async (what: 'real' | 'voice') => {
    if (what === 'voice' && !ready) return setSetup(true)
    setPlaying(what)
    try { await (what === 'voice' ? hearSynthetic(word) : clip ? play(clip) : hearOnline(word).then((ok) => { if (!ok) toast('Nobody has recorded this word there.') })) } catch (e) { fail(e) } finally { setPlaying((p) => (p === what ? null : p)) }
  }
  const keep = async () => {
    if (saving) return
    if (!saved && !save && !ready) return setSetup(true)
    setSaving(true)
    try {
      if (saved) { await unsaveWord(card); toast('Taken out of your review') } else {
        if (save) await save.run()
        else {
          const item = await window.yokuyo.voice.sayWord(spoken(word), voiceStyle(settings.voiceStyle))
          if (!useApp.getState().items.some((i) => i.id === item.id)) useApp.setState((s) => ({ items: [item, ...s.items] }))
          const track = item.subtitles.find((t) => t.id === item.activeSubtitleId) ?? item.subtitles[0]
          const [cue] = track ? await window.yokuyo.subtitles.cues(item.id, track.id) : []
          const line = cue && (await engine.analyzeText(cue.text))
          if (!line) throw new Error('The word could not be saved. Try again.')
          await saveWord(card, { mediaId: item.id, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, range: { from: 0, to: line.tokens.length - 1 } })
        }
        toast(`${word.word} is in your daily review`, 'good', { label: 'Review', run: () => useApp.getState().go({ name: 'review' }) })
      }
    } catch (e) { fail(e) } finally { setSaving(false) }
  }
  const missing = voice && !voice.ok
  const pictures = settings.wordPictures
  const had = usePicture(word)
  const auto = useAutoPicture(word, !had && !!own && !hasDrawing(own))
  const [step, setStep] = useState<{ key: string; step: PictureStep } | null>(null)
  const adding = pictures && step?.key === key ? step.step : null
  const add = (s: PictureStep | null) => setStep(s && { key, step: s })
  const image = pictures ? had ?? auto : undefined
  const [picking, setPicking] = useState<Picking | null>(null)
  const box = useRef<HTMLElement>(null)
  useTakesPictures(pictures ? word : null, () => box.current, () => add(null))

  return (
    <article ref={box} className={`word-card ${pattern ? `pat-${pattern}` : ''}`} aria-label={word.word}>
      <div className="word-body">
        <div className="entry-head word-body-text">
        <h2 lang="ja">{word.word}</h2>
        {word.kana && <p><span lang="ja">{word.kana !== word.word && word.kana}</span> {engine.toRomaji(word.kana)} <span className="word-ipa" data-tip="IPA, how it sounds">[{wordIpa(word)}]</span></p>}
        {word.meaning && englishPlace(dictionaries) === 'head' && <p className="word-meaning">{word.meaning}</p>}
        {word.also && <p className="quiet">Also written <span lang="ja">{word.also.slice(0, 5).join('、')}</span></p>}
      </div>
        {image && <WordImage key={image.file} word={word.word} src={pictureUrl(image)} from={image.from} />}
      </div>
      <KnownPicker forms={guess && form ? [form] : [...new Set([...(form ? [form] : []), word.word, ...(word.also ?? [])])]} />
      {children}
      {!sure && <p className="word-unsure">Several words sound like this, and their pitch differs. This is the most common one. Compare the others below.</p>}
      {sayable && pattern ? <div className="word-accent">
        <Pattern kana={[...word.morae, ...(ga ? ['が'] : [])]} accent={word.accents[0]} id={pattern} />
        <div><PatternName id={pattern} /><p>{describeAccent(word)}</p></div>
      </div> : own && <p className="quiet">{own.length ? 'Only your own dictionaries have this word, and they don’t give its pitch accent.' : 'No dictionary has this word.'}</p>}
      {word.accents.length > 1 && (
        <ul className="word-more" aria-label="Also said as">
          {word.accents.slice(1).map((a) => <li key={a}><span className="quiet">Some say</span><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></li>)}
        </ul>
      )}
      {(sayable || save || (settings.wordRecordings && word.kana)) && <div className="row">
        {(clip || (settings.wordRecordings && word.kana)) && <Button data-on={playing === 'real'} tip={clip ? SOURCE_TEXT[clip.source] : 'From JapanesePod101 or Wiktionary'} onClick={() => hear('real')}><Volume2 size={17} aria-hidden />Real recording</Button>}
        {!missing && sayable && <Button data-on={playing === 'voice'} tip="Synthetic voice, VOICEVOX Nemo" onClick={() => hear('voice')}><AudioLines size={17} aria-hidden />{ga ? <>Synthetic, with が</> : 'Synthetic voice'}</Button>}
        {review && (save || !missing) && (
          <Button variant={saved ? 'soft' : 'solid'} aria-pressed={saved} disabled={saving} tip={saved ? 'Take it out of the review' : undefined} onClick={keep}>
            {saved ? <BookmarkCheck size={17} aria-hidden /> : <BookmarkPlus size={17} aria-hidden />}{saved ? 'In your review' : 'Save to review'}
          </Button>
        )}
        {sayable && settings.wordSentences && <Button tip="Say it alone, with a particle and in sentences, and see whether its accent holds" onClick={() => tryWord(word)}><MessagesSquare size={17} aria-hidden />Try it in sentences</Button>}
      </div>}
      {sayable && settings.wordSentences && <LastTry word={word} />}
      {setup && !ready && <div className="word-setup"><p>The synthetic voice says the word with exactly this accent. It is downloaded once.</p><VoiceSetup /></div>}
      <Definitions key={key} word={word} found={own} look={onLook} />
      <div className="row"><Button variant="plain" className="word-write" onClick={() => setWriting(true)}><PenLine size={16} aria-hidden />{written ? 'Change your definition' : 'Write your own definition'}</Button>
        {pictures && <Button variant="plain" className="word-write" aria-expanded={!!adding} onClick={() => add(adding ? null : 'menu')}><ImagePlus size={16} aria-hidden />{image ? 'Change the picture' : 'Add a picture'}</Button>}</div>
      {adding && <PicturePanel key={key} word={word} meaning={word.meaning} had={had} auto={!!auto} step={adding} onStep={add} onDone={() => add(null)} onWeb={(site, text) => setPicking({ word: { word: word.word, kana: word.kana }, site, text })} />}
      {picking && <WebPicker {...picking} onClose={() => { setPicking(null); add(null) }} />}
      {writing && <DefineDialog word={word.word} kana={word.kana} had={written} onClose={() => setWriting(false)} />}
      {others.length > 0 && (
        <section className="word-others">
          <h3>Same kana, other words</h3>
          <ul>
            {others.map((o) => (
              <li key={wordKey(o)}><button type="button" onClick={() => onOpen(o)}><strong lang="ja">{o.word}</strong><KanaMarks word={o} /><span className="quiet">{gloss(o)}</span></button></li>
            ))}
          </ul>
        </section>
      )}
    </article>
  )
}
