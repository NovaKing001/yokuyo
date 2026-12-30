import { useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { BookDirection, BookFlow, BookFont, BookFoot, BookFurigana, BookPage } from '@shared/books'
import { THEMES } from '@shared/themes'
import type { ThemeChoice } from '@shared/themes'
import type { Settings } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { Button, Segmented, Select, Slider, Switch } from '@/components/ui'
import { FuriganaLevels, FuriganaOwn } from './Furigana'
import { useApp } from '@/store/app'

const FURIGANA: { value: BookFurigana; label: string }[] = [
  { value: 'printed', label: 'As printed' }, { value: 'all', label: 'On every word' }, { value: 'unknown', label: 'By word status' },
  { value: 'point', label: 'When I point at a word' }, { value: 'none', label: 'Never' },
]
const named = (names: string[], min: number, max: number) => (v: number) => names[Math.min(names.length - 1, Math.floor(((v - min) / (max - min)) * names.length))]
const spacing = named(['Narrow', 'Medium', 'Wide', 'Very wide'], 1.5, 3)
const margin = named(['Narrow', 'Medium', 'Wide'], 0, 1)

/** Where the number for each kind of page is. */
export const COUNT_OF = { words: 'bookWords', phrases: 'bookPhrases', sentences: 'bookSentences', paragraphs: 'bookParagraphs' } as const
const MOST = { words: 1000, phrases: 100, sentences: 50, paragraphs: 20 }
const PAGES: { value: BookPage; label: string }[] = [
  { value: 'full', label: 'As much as fits' }, { value: 'words', label: 'A number of words' }, { value: 'phrases', label: 'A number of phrases' },
  { value: 'sentences', label: 'A number of sentences' }, { value: 'paragraphs', label: 'A number of paragraphs' },
]
const HINTS = {
  words: 'Counted like the word statuses: endings go with their word, and particles don’t count.',
  phrases: 'A phrase ends at a comma or at the end of a sentence.',
  sentences: 'Something said in 「」 stays in one piece with its sentence.',
  paragraphs: 'What doesn’t fit in the window goes on on the next page.',
}

/** A number to type, or to change with the arrows. It is used once it makes sense. */
function Count({ unit }: { unit: keyof typeof COUNT_OF }) {
  const now = useApp((s) => s.settings[COUNT_OF[unit]])
  const set = useApp((s) => s.set)
  const [text, setText] = useState(String(now))
  useEffect(() => setText(String(now)), [now, unit])
  const use = (t: string) => { const n = Math.round(+t); if (t.trim() && n >= 1 && n <= MOST[unit]) void set({ [COUNT_OF[unit]]: n }) }
  return (
    <label className="field book-count"><span className="field-label">{unit[0].toUpperCase() + unit.slice(1)} on a page</span>
      <input type="number" min={1} max={MOST[unit]} step={unit === 'words' ? 10 : 1} value={text} onChange={(e) => { setText(e.target.value); use(e.target.value) }} onBlur={() => setText(String(now))} />
    </label>
  )
}

/** When books show furigana. */
export function BookFuriganaChoice() {
  const { settings: s, set } = useApp()
  const byStatus = s.bookFurigana === 'unknown'
  return (
    <>
      <div role="radiogroup" aria-label="Furigana in books" className="radios">
        {FURIGANA.map((f) => <label key={f.value} className="check"><input type="radio" name="book-furigana" checked={s.bookFurigana === f.value} onChange={() => set({ bookFurigana: f.value })} />{f.label}</label>)}
      </div>
      {byStatus && <Switch label="Always show what the book prints" checked={s.bookKeepPrinted} onChange={(v) => set({ bookKeepPrinted: v })}
        hint={s.bookKeepPrinted ? 'On: the ticked statuses only count for words the book prints no furigana for. Words you set to “Never” stay without' : 'Off: the ticked statuses count for every word'} />}
    </>
  )
}

/** The choices that are wanted most: in the reader itself, and in Settings. */
export function BookLook({ furigana = false }: { /** with the choice of furigana, which has a section of its own in Settings */ furigana?: boolean }) {
  const { settings: s, set } = useApp()
  return (
    <>
      <h3>Text</h3>
      <Segmented<BookDirection> label="Direction" value={s.bookDirection} options={[{ value: 'vertical', label: 'Vertical' }, { value: 'horizontal', label: 'Horizontal' }]} onChange={(v) => set({ bookDirection: v })} />
      <Segmented<BookFlow> label="Turning pages" value={s.bookFlow} options={[{ value: 'pages', label: 'Pages' }, { value: 'scroll', label: 'Scroll' }]} onChange={(v) => set({ bookFlow: v })} />
      {s.bookFlow === 'pages' && (
        <div className="book-pages">
          <Select label="A page holds" value={s.bookPage} options={PAGES} onChange={(v) => set({ bookPage: v as BookPage })} />
          {s.bookPage !== 'full' && <><Count key={s.bookPage} unit={s.bookPage} /><p className="quiet">{HINTS[s.bookPage]}</p></>}
          {s.bookPage === 'words' && <Switch label="End pages with a sentence" hint="A page may then hold a few words more or less" checked={s.bookWhole} onChange={(v) => set({ bookWhole: v })} />}
        </div>
      )}
      <Slider label="Size" min={14} max={48} step={1} value={s.bookSize} format={String} onChange={(v) => set({ bookSize: v })} />
      <Slider label="Space between lines" min={1.5} max={3} step={0.1} value={s.bookSpacing} format={spacing} onChange={(v) => set({ bookSpacing: v })} />
      <Slider label="Margins" min={0} max={1} step={0.05} value={s.bookMargin} format={margin} onChange={(v) => set({ bookMargin: v })} />
      {furigana && <><h3>Furigana</h3><BookFuriganaChoice />{s.bookFurigana === 'unknown' && <FuriganaLevels />}{s.bookFurigana !== 'none' && <FuriganaOwn />}</>}
      <h3>Words</h3>
      <Switch label="Show word statuses" hint="Off is Focused mode, also a button at the top of the book" checked={s.bookStatuses && s.knownWords} onChange={(v) => set(v ? { bookStatuses: true, knownWords: true } : { bookStatuses: false })} />
      <Switch label="Also mark the words you know" hint="Off keeps the page calm" disabled={!s.bookStatuses || !s.knownWords} checked={s.bookKnownAll} onChange={(v) => set({ bookKnownAll: v })} />
    </>
  )
}

/** Text that is kept a moment after it was typed, and at once when the field is left. */
export function useTyped(value: string, save: (v: string) => void): [string, (v: string) => void, () => void] {
  const [text, setText] = useState(value)
  const wait = useRef<{ timer: number; v: string } | null>(null)
  const latest = useRef(save)
  latest.current = save
  const flush = () => { if (!wait.current) return; clearTimeout(wait.current.timer); latest.current(wait.current.v); wait.current = null }
  useEffect(() => { if (!wait.current) setText(value) }, [value])
  useEffect(() => flush, [])
  return [text, (v) => { setText(v); if (wait.current) clearTimeout(wait.current.timer); wait.current = { v, timer: window.setTimeout(flush, 300) } }, flush]
}

const LOOK = ['bookSize', 'bookSpacing', 'bookMargin', 'bookFont', 'bookFontName', 'bookBold', 'bookLetters', 'bookLine', 'bookParaSpace', 'bookIndent', 'bookRuby', 'bookTheme', 'bookFoot', 'bookFade'] as const satisfies (keyof Settings)[]

function BookMore() {
  const { settings: s, set, toast, fail } = useApp()
  const [font, setFont, keepFont] = useTyped(s.bookFontName, (bookFontName) => void set({ bookFontName }))
  const [css, setCss, keepCss] = useTyped(s.bookCss, (bookCss) => void set({ bookCss }))
  const reset = () => {
    const before = Object.fromEntries(LOOK.map((k) => [k, s[k]]))
    set(Object.fromEntries(LOOK.map((k) => [k, DEFAULT_SETTINGS[k]]))).then(() => toast('Books look as they did at first', 'info', { label: 'Undo', run: () => void set(before) }), fail)
  }
  return (
    <>
      <h3>Letters</h3>
      <Segmented<BookFont> label="Font" value={s.bookFont} options={[{ value: 'round', label: 'Rounded' }, { value: 'mincho', label: 'Mincho' }, { value: 'gothic', label: 'Gothic' }, { value: 'own', label: 'Your own' }]} onChange={(v) => set({ bookFont: v })} />
      {s.bookFont === 'gothic' && <p className="quiet">This is the gothic font of your system.</p>}
      {s.bookFont === 'own' && <label className="field"><span className="field-label">Name of a font on this computer</span><input type="text" maxLength={100} value={font} placeholder="Noto Serif CJK JP" spellCheck={false} onChange={(e) => setFont(e.target.value)} onBlur={keepFont} /></label>}
      <Switch label="Bold" checked={s.bookBold} onChange={(v) => set({ bookBold: v })} />
      <Slider label="Space between letters" min={0} max={0.3} step={0.02} value={s.bookLetters} format={(v) => (v ? `${Math.round(v * 100)}%` : 'None')} onChange={(v) => set({ bookLetters: v })} />
      <Slider label="Size of furigana" min={0.35} max={0.7} step={0.01} value={s.bookRuby} format={(v) => `${Math.round(v * 100)}% of the text`} onChange={(v) => set({ bookRuby: v })} />
      <h3>Page</h3>
      <Slider label="Longest line" min={10} max={80} step={1} value={s.bookLine} format={(v) => `${v} letters`} onChange={(v) => set({ bookLine: v })} />
      <Slider label="Space between paragraphs" min={0} max={2} step={0.5} value={s.bookParaSpace} format={(v) => (v ? `${v} ${v === 1 ? 'line' : 'lines'}` : 'None')} onChange={(v) => set({ bookParaSpace: v })} />
      <Switch label="Indent paragraphs" hint="The first line begins one letter further in" checked={s.bookIndent} onChange={(v) => set({ bookIndent: v })} />
      <Select label="Theme while you read" value={s.bookTheme} options={[{ value: '', label: 'Same as the app' }, { value: 'system', label: 'Same as system' }, ...THEMES.map((t) => ({ value: t.id, label: t.group === 'Catppuccin' ? `Catppuccin ${t.name}` : t.name }))]} onChange={(v) => set({ bookTheme: v as ThemeChoice | '' })} />
      <Select label="At the bottom of the page" value={s.bookFoot} options={[{ value: 'book', label: 'How much of the book is read' }, { value: 'chapter', label: 'How much of the chapter is read' }, { value: 'none', label: 'Nothing' }]} onChange={(v) => set({ bookFoot: v as BookFoot })} />
      <Switch label="Fade between pages" checked={s.bookFade} onChange={(v) => set({ bookFade: v })} />
      <Button onClick={reset}>Back to the usual look</Button>
      <h3>Your own CSS</h3>
      <p className="quiet">For the text of books only, and used as you type. It wins over everything above.</p>
      <label className="field"><span className="sr-only">CSS for books</span>
        <textarea className="code" rows={10} spellCheck={false} maxLength={100_000} value={css} placeholder={'body { color: #e8dcc0; }\np { text-align: justify; }\nh2 { color: var(--voice); }\nrt { color: var(--gold); }'} onChange={(e) => setCss(e.target.value)} onBlur={keepCss} /></label>
      <p className="quiet"><code>body</code> is the whole text, <code>p</code> a paragraph, <code>h2</code> to <code>h4</code> headings, <code>rt</code> furigana, <code>figure</code> a picture, and <code>.rd-word</code> a word. The colors of the theme are variables, such as <code>--text</code> and <code>--gold</code>.</p>
      {css && <Button onClick={() => { setCss(''); keepCss() }}>Clear the CSS</Button>}
    </>
  )
}

/** The Books section of the settings, also shown on top of the reader. */
export function BooksSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  return <Section id="books" title="Books"><BookLook /><BookMore /></Section>
}
