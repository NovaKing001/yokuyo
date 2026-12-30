import type { ComponentType, ReactNode } from 'react'
import { KNOWN_LEVELS, knownName } from '@shared/known'
import type { FuriganaRule } from '@shared/furigana'
import { X } from 'lucide-react'
import { Button, IconButton, Segmented, Switch } from '@/components/ui'
import { setFurigana } from '@/known/furigana'
import { usePart } from '@/lib/parts'
import { useApp } from '@/store/app'
import { BookFuriganaChoice } from './Books'

/** Which statuses get furigana: one choice for Watch and books. */
export function FuriganaLevels() {
  const { settings: s, set } = useApp()
  if (!s.knownWords) return <div className="furigana-levels"><p className="quiet">This needs Known words. While that is off, every word has furigana.</p><Button onClick={() => set({ knownWords: true })}>Turn on Known words</Button></div>
  const pick = (level: (typeof s.furiganaLevels)[number], on: boolean) => { const { settings } = useApp.getState(); void set({ furiganaLevels: [...settings.furiganaLevels.filter((l) => l !== level), ...(on ? [level] : [])] }) }
  return (
    <div className="furigana-levels" role="group" aria-label="Statuses with furigana">
      {KNOWN_LEVELS.map(({ level }) => <label key={level} className="check"><input type="checkbox" checked={s.furiganaLevels.includes(level)} onChange={(e) => pick(level, e.target.checked)} />{knownName(s.knownNames, level)}</label>)}
      <label className="check"><input type="checkbox" checked={s.furiganaPlain} onChange={(e) => set({ furiganaPlain: e.target.checked })} /><span>Numbers, and small words such as the <span lang="ja">校</span> in <span lang="ja">モデル校</span></span></label>
      <p className="quiet">The same choice counts in Watch and books. Practice has furigana on every word.</p>
    </div>
  )
}

/** Furigana in Watch. */
export function WatchFurigana({ levels = true }: { /** with the statuses to tick */ levels?: boolean }) {
  const { settings: s, set } = useApp()
  return (
    <>
      <Switch label="Furigana" checked={s.watchFurigana} onChange={(v) => set({ watchFurigana: v })} />
      {s.watchFurigana && (
        <div className="furigana-choice">
          <Segmented<'all' | 'status'> label="Furigana on" value={s.furiganaByStatus ? 'status' : 'all'} options={[{ value: 'all', label: 'Every word' }, { value: 'status', label: 'By word status' }]} onChange={(v) => set({ furiganaByStatus: v === 'status' })} />
          {levels && s.furiganaByStatus && <FuriganaLevels />}
        </div>
      )}
    </>
  )
}

/** The words that go their own way. */
export function FuriganaOwn() {
  const words = useApp((s) => s.settings.furiganaWords)
  const list = Object.entries(words).reverse()
  if (!list.length) return <p className="quiet">To choose for one word, open it in the pop-up dictionary and pick “Always” or “Never” next to Furigana.</p>
  return (
    <details className="anki-more">
      <summary>Words with their own furigana setting ({list.length})</summary>
      <ul className="furigana-own">
        {list.map(([word, rule]) => (
          <li key={word}><strong lang="ja">{word}</strong>
            <Segmented<FuriganaRule> label={`Furigana of ${word}`} value={rule} options={[{ value: 'always', label: 'Always' }, { value: 'never', label: 'Never' }]} onChange={(v) => void setFurigana([word], v)} />
            <IconButton label="Remove" onClick={() => void setFurigana([word], undefined)}><X size={17} /></IconButton></li>
        ))}
      </ul>
    </details>
  )
}

/** All that decides about furigana, in one place. The menus in Watch and in a book have the part for that screen. */
export function FuriganaSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings: s, set } = useApp()
  const watch = usePart('watch')
  const books = usePart('books')
  const byStatus = (watch && s.watchFurigana && s.furiganaByStatus) || (books && s.bookFurigana === 'unknown')
  return (
    <Section id="furigana" title="Furigana">
      <Switch label="Furigana in Practice" hint="On every word of the line, so that you can read it aloud" checked={s.showFurigana} onChange={(v) => set({ showFurigana: v })} />
      {watch && <><h3>In Watch</h3><WatchFurigana levels={false} /></>}
      {books && <><h3>In books</h3><BookFuriganaChoice /></>}
      {byStatus && <><h3>Statuses with furigana</h3><FuriganaLevels /></>}
      <h3>Single words</h3>
      <FuriganaOwn />
      <Switch label="Listen for readings" hint="When a word can be read in several ways, like 方 (ほう or かた), Yokuyo uses the one it hears in the original" checked={s.hearReadings} onChange={(v) => set({ hearReadings: v })} />
    </Section>
  )
}
