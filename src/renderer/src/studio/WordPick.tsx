import { useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointer, MouseEvent as ReactMouse } from 'react'
import { BookOpen, MessagesSquare, Mic, Scissors, X, Volume2 } from 'lucide-react'
import type { WordRange } from '@shared/types'
import { Button, IconButton } from '@/components/ui'
import { extendPick, inRange, pickCount, pickText, spanOf } from '@/lib/wordgraph'
import { AddToList } from '@/playlist/AddToList'
import { lookable } from '@/dictionary/words'
import { tryPicked } from '@/sentences/tries'
import { useApp } from '@/store/app'
import { covers, sameRange, takesWith } from '@/lib/words'
import { ReadingMenu } from './ReadingMenu'
import { useController, useStudio } from './context'
import type { LineData, Phase, StudioState } from './controller'

/** Nothing else is going on, so words can be picked and played. */
export const isStill = (p: Phase) => p === 'idle' || p === 'result'

/** The whole line on screen, also while only some of its words are being practised. */
export function useWholeLine(): LineData | null {
  const c = useController()
  useStudio((s) => s.line)
  useStudio((s) => s.index)
  useStudio((s) => s.version)
  return c.wholeLine()
}

/** Click a word to pick and hear it; Shift or a drag takes in its neighbours; the only picked word again lets go. */
export function useWordPicking() {
  const c = useController()
  const pick = useStudio((s) => s.pick)
  const still = useStudio((s) => isStill(s.phase))
  const drag = useRef<{ from: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const play = (r: WordRange) => { c.pickWords(r); void c.hearWords('both', r) }
  useEffect(() => {
    const up = () => {
      const d = drag.current
      drag.current = null
      if (!d?.moved) return
      // Letting go over the word it began on also counts as a click there.
      dragged.current = true
      setTimeout(() => { dragged.current = false })
      if (document.activeElement instanceof HTMLElement && document.activeElement.matches('.word, .wgraph-word')) document.activeElement.blur()
      if (c.s.pick) void c.hearWords('both', c.s.pick)
    }
    const drop = () => { drag.current = null }
    addEventListener('pointerup', up)
    addEventListener('pointercancel', drop)
    return () => { removeEventListener('pointerup', up); removeEventListener('pointercancel', drop) }
  }, [c])
  return {
    pick,
    word: (token: number) => ({
      type: 'button' as const,
      'aria-pressed': inRange(pick, token),
      'aria-disabled': !still || undefined,
      onPointerDown: (e: ReactPointer<HTMLElement>) => {
        if (!still || e.button || e.shiftKey) return
        // A finger stays with the word it touched unless it is let go here.
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
        drag.current = { from: token, moved: false }
      },
      onPointerEnter: () => {
        const d = drag.current
        if (!d || (!d.moved && d.from === token)) return
        d.moved = true
        const next = spanOf(d.from, token)
        if (!sameRange(next, c.s.pick)) c.pickWords(next)
      },
      onClick: (e: ReactMouse<HTMLElement>) => {
        // After a mouse click, Space should go on playing and pausing, not press the word again.
        if (e.detail) e.currentTarget.blur()
        if (!still || dragged.current) return
        const now = c.s.pick
        if (e.shiftKey) return play(extendPick(now, token))
        if (now && now.from === token && now.to === token) return letGo(c)
        play({ from: token, to: token })
      },
    }),
  }
}
export function letGo(c: ReturnType<typeof useController>) {
  if (c.s.hearing) c.cancel()
  c.pickWords(null)
}

/** Whether the learner has said these words in a recording that was kept. */
function hasRecording({ take, history }: StudioState, line: LineData, pick: WordRange): boolean {
  if (take && !take.result.problem && take.cue.id === line.cue.id && covers(take.part, pick)) return true
  return !!line.text && takesWith(history, line.cue, line.text, pick).length > 0
}

/** What can be done with the picked words. */
export function PickBar({ line, pick, onSplit }: { line: LineData; pick: WordRange; onSplit?: () => void }) {
  const c = useController()
  const hearing = useStudio((s) => s.hearing)
  const looping = useApp((s) => s.settings.mode === 'loop')
  const yours = useStudio((s) => hasRecording(s, line, pick))
  const tries = useApp((s) => s.settings.wordSentences)
  if (!line.text) return null
  const { text } = line
  const many = pickCount(line.text, pick) > 1
  return (
    <div className="pick-bar" role="group" aria-label="Picked words">
      <b lang="ja">{pickText(line.text, pick)}</b>
      <Button variant="plain" shortcut="original" tip="Hear the original" data-on={hearing === 'original'} onClick={() => c.hearWords('original')}><Volume2 size={16} aria-hidden />Original</Button>
      <Button variant="plain" data-on={hearing === 'yours'} disabled={!yours} shortcut="yours" tip="Hear yours" onClick={() => c.hearWords('yours')}><Mic size={16} aria-hidden />Yours</Button>
      <Button variant="plain" shortcut="lookUp" tip="Look it up in the dictionary" onClick={() => c.lookUp()}><BookOpen size={16} aria-hidden />Look up</Button>
      {pick.from === pick.to && <ReadingMenu key={`${line.cue.id}/${pick.from}`} line={line} token={pick.from} />}
      <Button variant="soft" onClick={() => c.main()}>{looping ? 'Loop' : 'Practice'}<span className="pick-more">{many ? 'these words' : 'this word'}</span></Button>
      {tries && lookable(text, pick).length === 1 && <IconButton label="Try it in sentences" onClick={() => void tryPicked(text, pick)}><MessagesSquare size={16} /></IconButton>}
      <AddToList />
      {onSplit && <IconButton label="Make this a line of its own" shortcut="split" onClick={onSplit}><Scissors size={16} /></IconButton>}
      <IconButton label="Back to the whole line" shortcut="stop" onClick={() => letGo(c)}><X size={17} /></IconButton>
    </div>
  )
}
