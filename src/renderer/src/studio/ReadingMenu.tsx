import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { flat } from '@shared/readings'
import { isKana, romajiToKana, toHira } from '@engine/text/kana'
import { Button, Popover } from '@/components/ui'
import { engine } from '@/lib/engine'
import { lineReadings } from '@/lib/readings'
import { useApp } from '@/store/app'
import { useController } from './context'
import type { LineData } from './controller'

/** What was typed, in hiragana; null when it can't be read. */
export function typedReading(text: string): string | null {
  const t = text.normalize('NFKC').trim()
  const kana = isKana(t) ? toHira(t) : romajiToKana(t.toLowerCase())
  return kana && /^[ぁ-ゖー]{1,40}$/.test(kana) ? kana : null
}

/** How a picked word with kanji is read, and the other ways to read it. */
export function ReadingMenu({ line, token }: { line: LineData; token: number }) {
  const word = line.text?.tokens[token]
  if (!word?.reading || !/[\p{Script=Han}々]/u.test(word.surface) || line.cue.said) return null
  return (
    <Popover letGo label="Change how this word is read" className="btn btn-plain reading-btn" button={<><span lang="ja">{word.reading}</span><ChevronDown size={14} aria-hidden /></>}>
      {(close) => <Choices line={line} token={token} close={close} />}
    </Popover>
  )
}

function Choices({ line, token, close }: { line: LineData; token: number; close: () => void }) {
  const c = useController()
  const fail = useApp((s) => s.fail)
  const word = line.text!.tokens[token]
  const at = line.text!.tokens.slice(0, token).reduce((n, t) => n + t.surface.length, 0)
  const now = lineReadings(line.cue)?.find((r) => r.at === at)
  const [ways, setWays] = useState<string[]>([word.reading])
  const [own, setOwn] = useState('')
  const typed = typedReading(own)
  useEffect(() => {
    let live = true
    engine.readingsAt(flat(line.cue.text), at, lineReadings(line.cue)).then((w) => { if (live && w.length) setWays(w) }, fail)
    return () => { live = false }
  }, [line, at, fail])
  const choose = (kana: string | null) => { close(); c.chooseReading(token, kana).catch(fail) }
  return (
    <div className="menu-form reading-menu">
      <h3>How <span lang="ja">{word.surface}</span> is read here</h3>
      <div className="reading-ways" role="group" aria-label="Readings">
        {ways.slice(0, 12).map((kana) => <Button key={kana} lang="ja" data-on={kana === word.reading} aria-pressed={kana === word.reading} onClick={() => choose(kana)}>{kana}</Button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (typed) choose(typed) }}>
        <label className="field"><span className="field-label">Another reading</span>
          <input type="text" lang="ja" value={own} spellCheck={false} placeholder="かな or romaji" onChange={(e) => setOwn(e.target.value)} />
        </label>
        <Button type="submit" disabled={!typed}>Use{typed && <span lang="ja">{typed}</span>}</Button>
      </form>
      <p className="quiet">{now?.by === 'hand' ? 'You chose this reading.' : now ? 'Heard in the original. The dictionary would read it differently.' : 'This is the usual reading in a sentence like this.'}</p>
      {now?.by === 'hand' && <Button variant="plain" onClick={() => choose(null)}>Let Yokuyo choose</Button>}
    </div>
  )
}
