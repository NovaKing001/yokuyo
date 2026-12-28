import { KNOWN_LEVELS, knownName } from '@shared/known'
import { SOURCE_NAMES, markOf } from '@/lib/known'
import { useApp } from '@/store/app'
import { markWord, useLevel } from './marks'

/** How well a word is known, and a way to say otherwise. Pressing what you chose takes your mark away. */
export function KnownPicker({ forms }: { forms: string[] }) {
  const on = useApp((s) => s.settings.knownWords)
  const names = useApp((s) => s.settings.knownNames)
  const found = useLevel(forms)
  if (!on) return null
  const now = found?.level ?? 0
  return (
    <div className="known-picker" data-no-scan>
      <div role="group" aria-label="How well you know this word">
        {KNOWN_LEVELS.map(({ level }) => (
          <button key={level} type="button" data-known={markOf(level, true)} aria-pressed={now === level} onClick={() => void markWord(forms, found?.source === 'own' && now === level ? null : level)}>{knownName(names, level)}</button>
        ))}
      </div>
      {found && <span className="quiet">{SOURCE_NAMES[found.source]}</span>}
    </div>
  )
}
