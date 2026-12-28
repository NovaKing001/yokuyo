import { useEffect, useState } from 'react'
import { Check, CircleHelp, X } from 'lucide-react'
import { PatternName } from '@/components/PatternName'
import { accentVerdict, accentWord, type AccentVerdict } from '@/lib/accentword'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'
import type { TakeView } from './controller'

const known = new WeakMap<TakeView, Promise<AccentVerdict | null>>()
function judge(take: TakeView): Promise<AccentVerdict | null> {
  const word = accentWord(take.line)
  if (!word) return Promise.resolve(null)
  let p = known.get(take)
  if (!p) {
    p = engine.measureMelody(take.recording, word.all).then((said) => said && accentVerdict(word, take.line, said))
      .catch((e: unknown) => { console.error('The accent could not be judged', e); return null })
    known.set(take, p)
  }
  return p
}

/** After a single word: whether it was said with its accent. The score doesn't change. */
export function AccentNote({ take }: { take: TakeView }) {
  const song = useApp((s) => s.settings.songMode)
  const [answer, setAnswer] = useState<{ take: TakeView; verdict: AccentVerdict | null } | null>(null)
  useEffect(() => {
    let on = true
    if (!song && take.mode === 'shadow') void judge(take).then((verdict) => { if (on) setAnswer({ take, verdict }) })
    return () => { on = false }
  }, [take, song])
  const a = answer?.take === take && !song ? answer.verdict : null
  if (!a) return null
  const { word } = a
  const after = (fall: number) => <>after <span lang="ja">{word.kana[fall - 1]}</span></>
  return (
    <div className={`accent-note is-${a.verdict}`} role="status">
      {a.verdict === 'right' ? <Check size={18} aria-hidden /> : a.verdict === 'wrong' ? <X size={18} aria-hidden /> : <CircleHelp size={18} aria-hidden />}
      <div>
        <p>{a.verdict === 'right' ? <>Right accent: {word.fall ? <>it falls {after(word.fall)}</> : 'it stays up'}.</>
          : a.verdict === 'wrong' ? <>{a.heard ? <>You dropped {after(a.heard)}.</> : 'Your voice stayed up.'} The word {word.fall ? <>falls {after(word.fall)}</> : 'stays up'}.</>
            : 'The accent was not clear enough to judge.'}</p>
        <PatternName id={word.pattern} />
      </div>
    </div>
  )
}
