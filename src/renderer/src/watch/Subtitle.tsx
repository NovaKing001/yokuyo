import { useEffect, useMemo, useRef, useState } from 'react'
import type { Cue, LineText, TextToken, WordRange } from '@shared/types'
import { WordDialog } from '@/dictionary/WordDialog'
import { partMorae } from '@/lib/kana'
import { moraPatterns, wordPatterns } from '@/lib/patterns'
import { useApp } from '@/store/app'
import { useFurigana } from '@/known/furigana'
import { useKnown } from '@/known/marks'
import { wordGroups } from '@/studio/Lyric'
import { aimAt, useAimMark } from '@/popup/open'
import { useWatch, useWatcher } from './context'
import { saidOf } from './spoken'

/** The line breaks of the subtitles, which the analysis turns into spaces of the same length. */
function rowBreaks(cue: Cue, text: LineText): Set<number> {
  const out = new Set<number>()
  if (cue.text.replace(/\s*\n\s*/g, ' ').length !== text.text.length || !cue.text.includes('\n')) return out
  const breaks = [...cue.text.replace(/\s*\n\s*/g, '\n')].flatMap((c, i) => (c === '\n' ? [i] : []))
  let at = 0
  text.tokens.forEach((t, i) => { if (breaks.includes(at)) out.add(i); at += t.surface.length })
  return out
}

function Words({ cue, text, onWord }: { cue: Cue; text: LineText; onWord?: (i: number) => void }) {
  const { showAccent, watchSpoken } = useApp((s) => s.settings)
  const furigana = useFurigana(text)
  const colors = useMemo(() => (showAccent ? moraPatterns(text, wordPatterns(text)) : []), [showAccent, text])
  const known = useKnown(text)
  const breaks = useMemo(() => rowBreaks(cue, text), [cue, text])
  const piece = (t: TextToken, at: number) => (
    <>
      {partMorae(t).map(({ part, from, count }, i) => {
        const said = watchSpoken ? <span className="watch-said" data-from={from} data-count={count}>{part.text}</span> : part.text
        const base = showAccent && colors.slice(from, from + count).some(Boolean)
          ? <span className="watch-part">{said}<span className="accent" aria-hidden="true">{text.morae.slice(from, from + count).map((m, k) => <i key={k} className={`${m.high ? 'hi' : ''} ${m.dropAfter ? 'drop' : ''} ${colors[from + k] ? `pat-${colors[from + k]}` : ''}`} />)}</span></span>
          : said
        return furigana[at] && part.ruby ? <ruby key={i}>{base}<rt>{part.ruby}</rt></ruby> : <span key={i}>{base}</span>
      })}
    </>
  )
  return wordGroups(text.tokens).map((group, g) => {
    const first = text.tokens.indexOf(group[0])
    if (breaks.has(first)) return <br key={g} />
    return (
      <span key={g} className="watch-group">
        {group.map((t, k) => (!t.moraCount ? <span key={k}>{t.surface}</span>
          : onWord ? <button key={k} type="button" data-known={known[first + k]} onClick={(e) => { e.stopPropagation(); onWord(first + k) }}>{piece(t, first + k)}</button> : <span key={k} data-known={known[first + k]}>{piece(t, first + k)}</span>))}
      </span>
    )
  })
}

/** Fills the words with color as they are said. Written straight into the page, as nothing else changes that often. */
function useSaid(text: LineText | null) {
  const c = useWatcher()
  const box = useRef<HTMLParagraphElement>(null)
  const times = useWatch((s) => s.times)
  const playing = useWatch((s) => s.playing)
  const { showAccent, watchSpoken } = useApp((s) => s.settings)
  const furigana = useFurigana(text)
  useEffect(() => {
    const parts = watchSpoken ? [...(box.current?.querySelectorAll<HTMLElement>('.watch-said') ?? [])].map((el) => ({ el, from: +el.dataset.from!, count: +el.dataset.count!, p: '' })) : []
    if (!parts.length) return
    const paint = () => {
      const now = c.media.currentTime
      for (const part of parts) {
        const p = `${(saidOf(times, part.from, part.count, now) * 100).toFixed(1)}%`
        if (p !== part.p) part.el.style.setProperty('--p', (part.p = p))
      }
    }
    paint()
    if (!playing) {
      c.media.addEventListener('seeked', paint)
      return () => c.media.removeEventListener('seeked', paint)
    }
    // 30 times a second looks smooth, and each time the picture has to be put together again.
    let last = 0
    let raf = requestAnimationFrame(function run(at) {
      if (at - last > 30) { last = at; paint() }
      raf = requestAnimationFrame(run)
    })
    return () => cancelAnimationFrame(raf)
  }, [c, text, times, playing, furigana, showAccent, watchSpoken])
  return box
}

/** The line that is said now, over the video. */
export function Subtitle({ off, both }: { off: boolean; both: boolean }) {
  const c = useWatcher()
  const cue = useWatch((s) => (s.shown ? s.cues[s.index] : undefined))
  const text = useWatch((s) => s.text)
  useWatch((s) => s.translations)
  const hidden = useWatch((s) => s.hidden)
  const { popupDictionary, watchStopOpen, watchBlur, watchSize } = useApp((s) => s.settings)
  const said = useSaid(text)
  const [looking, setLooking] = useState<{ cue: Cue; text: LineText; pick: WordRange } | null>(null)
  const translation = cue && both ? c.translationLeft(cue) : ''
  const stoppedFor = useWatch((s) => s.stoppedFor)
  useEffect(() => {
    const line = said.current
    if (stoppedFor && line) return aimAt(line, stoppedFor.at, stoppedFor.names, watchStopOpen && popupDictionary)
    // Only what was set when it stopped counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stoppedFor])
  useAimMark()
  // Without the pop-up, a word opens the whole entry.
  const onWord = popupDictionary || !cue || !text ? undefined : (i: number) => { c.hold('word'); setLooking({ cue, text, pick: { from: i, to: i } }) }
  return (
    <div className="watch-subs" style={{ '--subs': Math.min(2, Math.max(0.6, watchSize)) } as React.CSSProperties}>
      {cue?.text.trim() && !off && !hidden.has(cue.id) && (
        <p className="watch-line" lang="ja" ref={said} data-scan="hover" data-scan-cue={cue.id}>
          {text ? <Words cue={cue} text={text} onWord={onWord} /> : cue.text.split('\n').flatMap((row, i) => (i ? [<br key={`b${i}`} />, row] : [row]))}
        </p>
      )}
      {translation && <p key={cue!.id} className={`watch-translation ${watchBlur ? 'is-blurred' : ''}`} tabIndex={watchBlur ? 0 : undefined}>{translation}</p>}
      {looking && <WordDialog mediaId={c.mediaId} {...looking} onClose={() => { setLooking(null); c.release('word') }} />}
    </div>
  )
}
