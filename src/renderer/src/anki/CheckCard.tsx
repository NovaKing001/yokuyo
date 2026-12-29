import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Pause, Play, Plus } from 'lucide-react'
import type { AnkiRequest } from '@shared/types'
import { Button, Dialog, IconButton } from '@/components/ui'
import { engine } from '@/lib/engine'
import { message } from '@/lib/format'
import { ankiFurigana } from '@/lib/kana'
import { findAgain, joinLines } from '@/lib/mining'
import { getHost, type Line } from '@/popup/store'
import { useApp } from '@/store/app'
import { deliver, useMining, type Mined } from './mine'

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, '')
const STEP = 0.1

function Nudge({ label, value, from, change }: { label: string; value: number; from: number; change: (by: number) => void }) {
  const by = Math.round((value - from) * 10) / 10
  return (
    <div className="card-nudge" role="group" aria-label={label}>
      <span>{label}</span>
      <IconButton label={`${label} earlier`} onClick={() => change(-STEP)}><Minus size={16} /></IconButton>
      <output>{by ? `${by > 0 ? '+' : '−'}${Math.abs(by).toFixed(1)} s` : 'as is'}</output>
      <IconButton label={`${label} later`} onClick={() => change(STEP)}><Plus size={16} /></IconButton>
    </div>
  )
}

function Check({ mined }: { mined: Mined }) {
  const { request, index } = mined
  const cues: Line[] = mined.cues
  /** null for a sentence of a book, which has no times and no picture */
  const media = mined.translationFor ? mined : null
  const video = useApp((s) => !!media && s.items.find((i) => i.id === media.request.mediaId)?.kind === 'video')
  const [lines, setLines] = useState<[number, number]>([index, index])
  const whole: [number, number] = media ? [media.request.start, media.request.end] : [0, 0]
  const [times, setTimes] = useState<[number, number]>(whole)
  const [sentence, setSentence] = useState(request.sentence)
  const [translation, setTranslation] = useState(request.translation ?? '')
  const [shot, setShot] = useState<number | undefined>(media?.request.shotAt)
  const [look, setLook] = useState<{ audio?: string; picture?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const sound = useRef<HTMLAudioElement>(null)
  const close = () => useMining.setState({ open: null })

  useEffect(() => { const host = getHost(); host?.hold?.(); return () => host?.release?.() }, [])
  const [start, end] = times
  const at = shot ?? (start + end) / 2
  /** The card as it is now. `text`: its sentence, which the voice has to say again when it was changed. */
  const made = (text: string): AnkiRequest => {
    if (media) return { ...media.request, start, end, ...(video ? { shotAt: at } : {}) }
    const r = mined.request as Extract<AnkiRequest, { book: object }>
    return { ...r, sentence: text, book: text === r.sentence.trim() ? r.book : { ...r.book, spoken: undefined } }
  }
  const said = sentence.trim()
  useEffect(() => {
    if (!media && !said) return
    let live = true
    // Several presses in a row are one change.
    const timer = setTimeout(() => {
      window.yokuyo.anki.preview(media ? { ...media.request, start, end, shotAt: at } : made(said)).then((r) => { if (live) { setLook(r); setError(null) } }, (e: unknown) => { if (live) { setLook({}); setError(message(e)) } })
    }, !look ? 0 : media ? 300 : 700)
    return () => { live = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, start, end, at, media ? '' : said])

  const take = (side: -1 | 1) => {
    const i = side < 0 ? lines[0] - 1 : lines[1] + 1
    const cue = cues[i]
    if (!cue) return
    const text = oneLine(cue.text)
    setLines(side < 0 ? [i, lines[1]] : [lines[0], i])
    if (!media) return setSentence((s) => (side < 0 ? text + s : s + text)) // nothing is missing between them
    const timed = media.cues[i]
    const more = media.translationFor(timed)
    setTimes(side < 0 ? [Math.min(start, timed.start), end] : [start, Math.max(end, timed.end)])
    setShot(at) // the picture stays with the line it was for
    setSentence((s) => (side < 0 ? joinLines(text, s) : joinLines(s, text)))
    // A translation that spans both lines is there already.
    if (more && !translation.includes(more)) setTranslation((t) => (side < 0 ? `${more} ${t}` : `${t} ${more}`).trim())
  }
  const move = (which: 0 | 1, by: number) => {
    const next: [number, number] = [...times]
    next[which] = Math.max(0, Math.round((next[which] + by) * 1000) / 1000)
    if (next[1] - next[0] >= 0.2) setTimes(next)
  }
  const bold = useMemo(() => {
    const w = request.word
    if (!w?.at) return undefined
    const word = request.sentence.slice(...w.at)
    // Text taken in before the word moves it along.
    return findAgain(sentence, word, w.at[0] + Math.max(0, sentence.indexOf(request.sentence)))
  }, [request, sentence])
  const changed = sentence !== request.sentence || translation !== (request.translation ?? '') || start !== whole[0] || end !== whole[1] || shot !== media?.request.shotAt

  const send = async (mode: AnkiRequest['mode']) => {
    setBusy(true)
    try {
      const same = said === request.sentence.trim()
      const furigana = same ? request.sentenceFurigana : await engine.analyzeText(said).then(ankiFurigana, () => undefined)
      const lead = sentence.length - sentence.trimStart().length
      await deliver({
        ...made(said), mode, sentence: said, sentenceFurigana: furigana, translation: translation.trim() || undefined,
        ...(request.word ? { word: { ...request.word, at: bold && [bold[0] - lead, bold[1] - lead] } } : {}),
      })
      close()
    } catch (e) { useApp.getState().fail(e); setBusy(false) }
  }
  const listen = () => { const a = sound.current; if (!a) return; if (a.paused) { a.currentTime = 0; void a.play().catch(useApp.getState().fail) } else a.pause() }
  const w = request.word
  return (
    <Dialog title="Check the card" className="card-check" onClose={close} footer={
      <>
        {changed && <Button variant="plain" className="card-reset" disabled={busy} onClick={() => { setLines([index, index]); setTimes(whole); setSentence(request.sentence); setTranslation(request.translation ?? ''); setShot(media?.request.shotAt) }}>Start over</Button>}
        <Button disabled={busy || !sentence.trim()} tip={media ? 'Puts the line, its sound and its picture on the card you added last' : 'Puts the sentence and its sound on the card you added last'} onClick={() => send('update-last')}>Add to my last card</Button>
        <Button variant="solid" data-autofocus disabled={busy || !sentence.trim()} onClick={() => send('new')}>{busy ? 'Sending' : 'Add the card'}</Button>
      </>
    }>
      {w && <p className="card-word"><strong lang="ja">{w.word}</strong>{w.kana !== w.word && <span lang="ja">{w.kana}</span>}{w.meaning && <span className="quiet">{w.meaning}</span>}</p>}
      <div className="card-media">
        {media && (look?.picture ? <img src={look.picture} alt="Picture for the card" /> : <div className="card-blank">{look ? 'No picture' : 'Loading'}</div>)}
        <div className="card-sound">
          <Button disabled={!look?.audio} onClick={listen}>{playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />}{playing ? 'Stop' : 'Hear it'}</Button>
          <audio ref={sound} src={look?.audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
          {media ? (
            <>
              <Nudge label="Begins" value={start} from={media.cues[lines[0]]?.start ?? whole[0]} change={(by) => move(0, by)} />
              <Nudge label="Ends" value={end} from={media.cues[lines[1]]?.end ?? whole[1]} change={(by) => move(1, by)} />
            </>
          ) : <p className="quiet">{!look ? 'The synthetic voice is getting ready.' : look.audio ? 'Said by the synthetic voice.' : 'This card has no sound. For sound, set up the synthetic voice and give it a field in Settings.'}</p>}
          {video && look?.picture && (
            <div className="card-nudge" role="group" aria-label="Picture">
              <span>Picture</span>
              <IconButton label="Picture a little earlier" disabled={at - 0.25 < start - 1} onClick={() => setShot(at - 0.25)}><ChevronLeft size={18} /></IconButton>
              <IconButton label="Picture a little later" disabled={at + 0.25 > end + 1} onClick={() => setShot(at + 0.25)}><ChevronRight size={18} /></IconButton>
            </div>
          )}
        </div>
      </div>
      {error && <p role="alert" className="is-error">{error}</p>}
      <div className="field">
        <label className="field-label" htmlFor="card-sentence">Sentence</label>
        <textarea id="card-sentence" lang="ja" rows={2} value={sentence} onChange={(e) => setSentence(e.target.value.replace(/\n/g, ''))} />
        {w?.at && !bold && <p className="quiet">The word is no longer in the sentence, so it won’t be in bold.</p>}
        <div className="row">
          <Button disabled={lines[0] <= 0} onClick={() => take(-1)}><Plus size={16} aria-hidden />{media ? 'Line' : 'Sentence'} before</Button>
          <Button disabled={lines[1] >= cues.length - 1} onClick={() => take(1)}><Plus size={16} aria-hidden />{media ? 'Line' : 'Sentence'} after</Button>
        </div>
      </div>
      <label className="field"><span className="field-label">Translation</span>
        <textarea rows={2} value={translation} onChange={(e) => setTranslation(e.target.value)} /></label>
    </Dialog>
  )
}

/** The card as it will be, to be put right before it goes to Anki. */
export function CheckCard() {
  const mined = useMining((s) => s.open)
  return mined && <Check key={`${mined.translationFor ? `${mined.request.mediaId} ${mined.request.start}` : mined.request.sentence} ${mined.request.word?.word ?? ''}`} mined={mined} />
}
