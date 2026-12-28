import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Pause, Play, Plus } from 'lucide-react'
import type { AnkiRequest } from '@shared/types'
import { Button, Dialog, IconButton } from '@/components/ui'
import { engine } from '@/lib/engine'
import { message } from '@/lib/format'
import { ankiFurigana } from '@/lib/kana'
import { findAgain, joinLines } from '@/lib/mining'
import { getHost } from '@/popup/store'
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
  const { request, cues, index, translationFor } = mined
  const video = useApp((s) => s.items.find((i) => i.id === request.mediaId)?.kind === 'video')
  const [lines, setLines] = useState<[number, number]>([index, index])
  const [times, setTimes] = useState<[number, number]>([request.start, request.end])
  const [sentence, setSentence] = useState(request.sentence)
  const [translation, setTranslation] = useState(request.translation ?? '')
  const [shot, setShot] = useState<number | undefined>(request.shotAt)
  const [look, setLook] = useState<{ audio?: string; picture?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const sound = useRef<HTMLAudioElement>(null)
  const close = () => useMining.setState({ open: null })

  useEffect(() => { const host = getHost(); host?.hold?.(); return () => host?.release?.() }, [])
  const [start, end] = times
  const at = shot ?? (start + end) / 2
  useEffect(() => {
    let live = true
    // Several presses in a row are one change.
    const timer = setTimeout(() => {
      window.yokuyo.anki.preview({ ...request, start, end, shotAt: at }).then((r) => { if (live) { setLook(r); setError(null) } }, (e: unknown) => { if (live) { setLook({}); setError(message(e)) } })
    }, look ? 300 : 0)
    return () => { live = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, start, end, at])

  const take = (side: -1 | 1) => {
    const i = side < 0 ? lines[0] - 1 : lines[1] + 1
    const cue = cues[i]
    if (!cue) return
    const text = oneLine(cue.text)
    const more = translationFor(cue)
    setLines(side < 0 ? [i, lines[1]] : [lines[0], i])
    setTimes(side < 0 ? [Math.min(start, cue.start), end] : [start, Math.max(end, cue.end)])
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
  const changed = sentence !== request.sentence || translation !== (request.translation ?? '') || start !== request.start || end !== request.end || shot !== request.shotAt

  const send = async (mode: AnkiRequest['mode']) => {
    setBusy(true)
    try {
      const said = sentence.trim()
      const same = said === request.sentence.trim()
      const furigana = same ? request.sentenceFurigana : await engine.analyzeText(said).then(ankiFurigana, () => undefined)
      const lead = sentence.length - sentence.trimStart().length
      await deliver({
        ...request, mode, start, end, sentence: said, sentenceFurigana: furigana, translation: translation.trim() || undefined, ...(video ? { shotAt: at } : {}),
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
        {changed && <Button variant="plain" className="card-reset" disabled={busy} onClick={() => { setLines([index, index]); setTimes([request.start, request.end]); setSentence(request.sentence); setTranslation(request.translation ?? ''); setShot(request.shotAt) }}>Start over</Button>}
        <Button disabled={busy || !sentence.trim()} tip="Puts the line, its sound and its picture on the card you added last" onClick={() => send('update-last')}>Add to my last card</Button>
        <Button variant="solid" data-autofocus disabled={busy || !sentence.trim()} onClick={() => send('new')}>{busy ? 'Sending' : 'Add the card'}</Button>
      </>
    }>
      {w && <p className="card-word"><strong lang="ja">{w.word}</strong>{w.kana !== w.word && <span lang="ja">{w.kana}</span>}{w.meaning && <span className="quiet">{w.meaning}</span>}</p>}
      <div className="card-media">
        {look?.picture ? <img src={look.picture} alt="Picture for the card" /> : <div className="card-blank">{look ? 'No picture' : 'Loading'}</div>}
        <div className="card-sound">
          <Button disabled={!look?.audio} onClick={listen}>{playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />}{playing ? 'Stop' : 'Hear it'}</Button>
          <audio ref={sound} src={look?.audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
          <Nudge label="Begins" value={start} from={cues[lines[0]]?.start ?? request.start} change={(by) => move(0, by)} />
          <Nudge label="Ends" value={end} from={cues[lines[1]]?.end ?? request.end} change={(by) => move(1, by)} />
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
          <Button disabled={lines[0] <= 0} onClick={() => take(-1)}><Plus size={16} aria-hidden />Line before</Button>
          <Button disabled={lines[1] >= cues.length - 1} onClick={() => take(1)}><Plus size={16} aria-hidden />Line after</Button>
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
  return mined && <Check key={`${mined.request.mediaId} ${mined.request.start} ${mined.request.word?.word ?? ''}`} mined={mined} />
}
