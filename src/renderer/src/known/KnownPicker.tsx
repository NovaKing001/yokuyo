import type { KnownLevel } from '@shared/types'
import { LEVEL_NAMES, SOURCE_NAMES } from '@/lib/known'
import { useApp } from '@/store/app'
import { markWord, useLevel } from './marks'

const CHOICES: { level: KnownLevel; label: string; mark: string }[] = [
  { level: 1, label: 'Unknown', mark: 'new' }, { level: 2, label: 'Learning', mark: 'learning' }, { level: 5, label: 'Known', mark: 'known' }, { level: -1, label: 'Ignore', mark: '' },
]

/** How well a word is known, and a way to say otherwise. Pressing what you chose takes your mark away. */
export function KnownPicker({ forms }: { forms: string[] }) {
  const on = useApp((s) => s.settings.knownWords)
  const found = useLevel(forms)
  if (!on) return null
  return (
    <div className="known-picker" data-no-scan>
      <div role="group" aria-label="How well you know this word">
        {CHOICES.map(({ level, label, mark }) => {
          const mine = found?.source === 'own' && found.level === level
          return <button key={level} type="button" data-known={mark || undefined} aria-pressed={found?.level === level || (level === 5 && (found?.level ?? 0) > 2)} onClick={() => void markWord(forms, mine ? null : level)}>{label}</button>
        })}
      </div>
      <span className="quiet">{found ? `${LEVEL_NAMES[found.level]}, ${SOURCE_NAMES[found.source]}` : 'New to you'}</span>
    </div>
  )
}
