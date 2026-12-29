import type { FuriganaRule } from '@shared/furigana'
import { canHaveFurigana, ruleOf } from '@/lib/furigana'
import { useApp } from '@/store/app'
import { setFurigana } from './furigana'

const CHOICES: { rule?: FuriganaRule; label: string; tip: string }[] = [
  { label: 'As set', tip: 'As chosen in Settings for all words' }, { rule: 'always', label: 'Always', tip: 'Whatever its status' }, { rule: 'never', label: 'Never', tip: 'Whatever its status' },
]
/** Whether this one word has furigana, everywhere it stands. */
export function FuriganaPicker({ forms }: { forms: string[] }) {
  const now = useApp((s) => ruleOf(s.settings.furiganaWords, forms))
  if (!forms.some(canHaveFurigana)) return null
  return (
    <div className="furigana-picker" role="group" aria-label="Furigana of this word" data-no-scan>
      <span>Furigana</span>
      {CHOICES.map(({ rule, label, tip }) => <button key={label} type="button" aria-pressed={now === rule} data-tip={tip} onClick={() => void setFurigana(forms, rule)}>{label}</button>)}
    </div>
  )
}
