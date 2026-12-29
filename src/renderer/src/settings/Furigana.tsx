import { KNOWN_LEVELS, knownName } from '@shared/known'
import type { FuriganaRule } from '@shared/furigana'
import { X } from 'lucide-react'
import { Button, IconButton, Segmented, Switch } from '@/components/ui'
import { setFurigana } from '@/known/furigana'
import { useApp } from '@/store/app'

/** Which statuses get furigana: one choice for books, Watch and Practice. */
export function FuriganaLevels() {
  const { settings: s, set } = useApp()
  if (!s.knownWords) return <div className="furigana-levels"><p className="quiet">This needs word statuses. While they are off, every word has furigana.</p><Button onClick={() => set({ knownWords: true })}>Turn on word statuses</Button></div>
  const pick = (level: (typeof s.furiganaLevels)[number], on: boolean) => { const { settings } = useApp.getState(); void set({ furiganaLevels: [...settings.furiganaLevels.filter((l) => l !== level), ...(on ? [level] : [])] }) }
  return (
    <div className="furigana-levels" role="group" aria-label="Statuses with furigana">
      {KNOWN_LEVELS.map(({ level }) => <label key={level} className="check"><input type="checkbox" checked={s.furiganaLevels.includes(level)} onChange={(e) => pick(level, e.target.checked)} />{knownName(s.knownNames, level)}</label>)}
      <label className="check"><input type="checkbox" checked={s.furiganaPlain} onChange={(e) => set({ furiganaPlain: e.target.checked })} /><span>Words without a mark, such as numbers or the <span lang="ja">校</span> in <span lang="ja">モデル校</span></span></label>
      <p className="quiet">The same choice counts in books, Watch and Practice.</p>
    </div>
  )
}

/** Furigana in Watch, Practice and the review. */
export function FuriganaSetting() {
  const { settings: s, set } = useApp()
  return (
    <>
      <Switch label="Furigana" checked={s.showFurigana} onChange={(v) => set({ showFurigana: v })} />
      {s.showFurigana && (
        <div className="furigana-choice">
          <Segmented<'all' | 'status'> label="Furigana on" value={s.furiganaByStatus ? 'status' : 'all'} options={[{ value: 'all', label: 'Every word' }, { value: 'status', label: 'By word status' }]} onChange={(v) => set({ furiganaByStatus: v === 'status' })} />
          {s.furiganaByStatus && <FuriganaLevels />}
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
