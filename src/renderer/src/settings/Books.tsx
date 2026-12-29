import type { ComponentType, ReactNode } from 'react'
import type { BookDirection, BookFlow, BookFurigana } from '@shared/books'
import { Segmented, Slider, Switch } from '@/components/ui'
import { useApp } from '@/store/app'

const FURIGANA: { value: BookFurigana; label: string }[] = [
  { value: 'printed', label: 'As printed' }, { value: 'all', label: 'On every word' }, { value: 'unknown', label: 'Only on words I don’t know well' },
  { value: 'point', label: 'When I point at a word' }, { value: 'none', label: 'Never' },
]
const named = (names: string[], min: number, max: number) => (v: number) => names[Math.min(names.length - 1, Math.floor(((v - min) / (max - min)) * names.length))]
const spacing = named(['Narrow', 'Medium', 'Wide', 'Very wide'], 1.5, 3)
const margin = named(['Narrow', 'Medium', 'Wide'], 0, 1)

/** How books look: in the reader itself, and in Settings. */
export function BookLook() {
  const { settings: s, set } = useApp()
  return (
    <>
      <h3>Text</h3>
      <Segmented<BookDirection> label="Direction" value={s.bookDirection} options={[{ value: 'vertical', label: 'Vertical' }, { value: 'horizontal', label: 'Horizontal' }]} onChange={(v) => set({ bookDirection: v })} />
      <Segmented<BookFlow> label="Turning pages" value={s.bookFlow} options={[{ value: 'pages', label: 'Pages' }, { value: 'scroll', label: 'Scroll' }]} onChange={(v) => set({ bookFlow: v })} />
      <Slider label="Size" min={14} max={48} step={1} value={s.bookSize} format={String} onChange={(v) => set({ bookSize: v })} />
      <Slider label="Space between lines" min={1.5} max={3} step={0.1} value={s.bookSpacing} format={spacing} onChange={(v) => set({ bookSpacing: v })} />
      <Slider label="Margins" min={0} max={1} step={0.05} value={s.bookMargin} format={margin} onChange={(v) => set({ bookMargin: v })} />
      <h3>Furigana</h3>
      <div role="radiogroup" aria-label="Furigana" className="radios">
        {FURIGANA.map((f) => <label key={f.value} className="check"><input type="radio" name="book-furigana" checked={s.bookFurigana === f.value} onChange={() => set({ bookFurigana: f.value })} />{f.label}</label>)}
      </div>
      <h3>Words</h3>
      <Switch label="Show word statuses" checked={s.bookStatuses && s.knownWords} onChange={(v) => set(v ? { bookStatuses: true, knownWords: true } : { bookStatuses: false })} />
      <Switch label="Also mark the words you know" hint="Off keeps the page calm" disabled={!s.bookStatuses || !s.knownWords} checked={s.bookKnownAll} onChange={(v) => set({ bookKnownAll: v })} />
    </>
  )
}

/** The Books section of the settings, also shown on top of the reader. */
export function BooksSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  return <Section id="books" title="Books"><BookLook /></Section>
}
