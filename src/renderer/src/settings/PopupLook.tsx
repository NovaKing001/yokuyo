import { useEffect, useState } from 'react'
import { AudioLines, Mic, Volume2 } from 'lucide-react'
import { OWN_FONT, POPUP_FONTS, POPUP_LOOK, POPUP_PARTS, type PopupPart } from '@shared/popup'
import type { DictWord, PopupLayout } from '@shared/types'
import { Button, IconButton, Select, Slider, Switch } from '@/components/ui'
import { usePart } from '@/lib/parts'
import { useOwn } from '@/dictionary/own'
import { usePopupLook } from '@/popup/look'
import { Card } from '@/popup/PopupLayer'
import type { Found, Open } from '@/popup/store'
import { useApp } from '@/store/app'

const sample = (word: DictWord): Found => ({ scan: { from: 0, to: word.word.length, word: word.word, reading: word.kana, entry: null }, entry: { word, others: [], sure: true } })
const SAMPLE: Open = {
  id: 0, pick: 0,
  found: [
    sample({ word: '話す', kana: 'はなす', morae: ['は', 'な', 'す'], accents: [2], meaning: 'to talk, to speak, to tell, to explain', kind: 'v', common: true }),
    sample({ word: '話', kana: 'はなし', morae: ['は', 'な', 'し'], accents: [3], meaning: 'talk, story', kind: 'n', common: true }),
  ],
  where: { root: document.createElement('span'), text: '話す', at: 0, from: 0, pieces: [] },
}

// Two people talking
const SAMPLE_PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" width="640" height="480"><rect width="160" height="120" fill="#f6d9b8"/><path d="M14 18h58a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H42L30 66V54H14a8 8 0 0 1-8-8V26a8 8 0 0 1 8-8z" fill="#fff"/><path d="M96 34h48a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-12v11l-11-11H96a8 8 0 0 1-8-8V42a8 8 0 0 1 8-8z" fill="#f29a8a"/><path d="M18 31h46M18 41h32" stroke="#d2a98a" stroke-width="4" stroke-linecap="round"/><circle cx="40" cy="86" r="13" fill="#5a4a42"/><circle cx="120" cy="90" r="13" fill="#8a5a3c"/><path d="M16 120q2-20 24-20t24 20zM96 120q2-16 24-16t24 16z" fill="#4f8f86"/></svg>')}`

/** A pop-up as it will look. Nothing in it can be pressed. */
function Sample({ books }: { books: boolean }) {
  const { style, ...look } = usePopupLook()
  const own = useOwn(SAMPLE.found[0].entry.word)
  const height = useApp((s) => s.settings.popupHeight)
  const full = useApp((s) => s.settings.popupLayout === 'full')
  return (
    <div className="pop-sample" role="img" aria-label="How the pop-up will look">
      <div inert className="word-pop" {...look} style={{ ...style, maxHeight: `min(${height}px, 32vh)` }}>
        <div className="word-pop-in">
          <Card open={SAMPLE} own={own} depth={0} sample={SAMPLE_PICTURE}>{books && (full ? <div className="word-pop-say"><Button><Volume2 size={17} aria-hidden />Hear the sentence</Button><Button variant="voice"><Mic size={17} aria-hidden />Practice it</Button></div> : <span className="quiet-say"><IconButton label="Hear the sentence"><AudioLines size={17} aria-hidden /></IconButton><IconButton className="quiet-mic" label="Practice the sentence"><Mic size={17} aria-hidden /></IconButton></span>)}</Card>
        </div>
      </div>
    </div>
  )
}

/** The names of the fonts on this computer. They stay here: nothing sends them anywhere. */
function useFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>([])
  useEffect(() => {
    let live = true
    const ask = (window as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
    // Without the list there are still Yokuyo's own choices.
    ask?.call(window).then((all) => { if (live) setFonts([...new Set(all.map((f) => f.family))].sort((a, b) => a.localeCompare(b))) }, () => {})
    return () => { live = false }
  }, [])
  return fonts
}

const percent = (v: number) => `${Math.round(v * 100)}%`

/** How the pop-up dictionary looks and what is in it. */
export function PopupLook() {
  const { settings: s, set } = useApp()
  const books = usePart('books')
  const fonts = useFonts()
  const own = s.popupFont.startsWith(OWN_FONT) ? s.popupFont.slice(OWN_FONT.length) : ''
  const names = own && !fonts.includes(own) ? [own, ...fonts] : fonts
  const parts = (Object.keys(POPUP_PARTS) as PopupPart[]).filter((p) => (p !== 'status' || s.knownWords) && (p !== 'sentence' || books))
  const show = (p: PopupPart, on: boolean) => set({ popupHide: [...s.popupHide.filter((x) => x !== p), ...(on ? [] : [p])] })
  const changed = (Object.keys(POPUP_LOOK) as (keyof typeof POPUP_LOOK)[]).some((k) => String(s[k]) !== String(POPUP_LOOK[k]))
  return (
    <div className="pop-look">
      <h3>How it looks</h3>
      <Select label="Layout" value={s.popupLayout} onChange={(v) => set({ popupLayout: v as PopupLayout })}
        options={[{ value: 'above', label: 'Definition first, reading above the word' }, { value: 'under', label: 'Definition first, reading under the word' }, { value: 'full', label: 'Every button and choice in sight' }]} />
      <Switch label="One dictionary at a time" hint="With arrows to the next one" checked={s.popupOneDict} onChange={(v) => set({ popupOneDict: v })} />
      <Slider label="Size of the text" min={0.7} max={1.8} step={0.05} value={s.popupText} format={percent} onChange={(v) => set({ popupText: v })} />
      <Slider label="Width" min={16} max={48} step={1} value={s.popupWidth} format={(v) => percent(v / POPUP_LOOK.popupWidth)} onChange={(v) => set({ popupWidth: v })} />
      <Slider label="Height at most" min={160} max={1000} step={20} value={s.popupHeight} format={(v) => `${v} pixels`} onChange={(v) => set({ popupHeight: v })} />
      <Select label="Font" value={s.popupFont} onChange={(v) => set({ popupFont: v })}
        options={[...POPUP_FONTS.map(({ value, label }) => ({ value, label })), ...names.map((f) => ({ value: OWN_FONT + f, label: f }))]} />
      <Switch label="Compact" hint="Less space between everything, so more fits in" checked={s.popupCompact} onChange={(v) => set({ popupCompact: v })} />
      <Switch label="Keep the word at the top" hint="While a long definition scrolls" checked={s.popupStick} onChange={(v) => set({ popupStick: v })} />
      <Slider label="See-through" min={0} max={0.4} step={0.05} value={+(1 - s.popupSolid).toFixed(2)} format={(v) => (v ? percent(v) : 'Off')} onChange={(v) => set({ popupSolid: +(1 - v).toFixed(2) })} />
      <h3>What it shows</h3>
      <div className="pop-parts" role="group" aria-label="What it shows">
        {parts.map((p) => <label key={p} className="check"><input type="checkbox" checked={!s.popupHide.includes(p)} onChange={(e) => show(p, e.target.checked)} />{POPUP_PARTS[p]}</label>)}
      </div>
      {changed && <Button onClick={() => set(POPUP_LOOK)}>Back to the usual look</Button>}
      <Sample books={books} />
    </div>
  )
}
