import { Ban } from 'lucide-react'
import { KNOWN_LEVELS, knownName } from '@shared/known'
import type { KnownLevel } from '@shared/types'
import type { ShortcutId } from '@shared/shortcuts'
import { SOURCE_NAMES, markOf, parentOf } from '@/lib/known'
import { useApp } from '@/store/app'
import type { Opened } from '@/lib/opens'
import { markWord, useKnownWords, useLevel } from './marks'

const keyFor = (level: KnownLevel): ShortcutId => (level === -1 ? 'levelIgnored' : `level${level}`)

/** How well a word is known, and a way to say otherwise. Pressing what you chose takes your mark away. `keys`: the shortcuts of the levels work here. */
export function KnownPicker({ forms, then, keys, missing, cry }: { forms: string[]; /** what a phrase follows */ then?: Opened; keys?: boolean; /** うわっ and the like */ cry?: boolean; /** no dictionary has the word */ missing?: boolean }) {
  const on = useApp((s) => s.settings.knownWords)
  const names = useApp((s) => s.settings.knownNames)
  const route = useApp((s) => s.route.name)
  const found = useLevel(forms, then)
  const follows = useKnownWords((s) => !!s.words && !!parentOf(s.words, forms))
  const quiet = useApp((s) => s.settings.knownSkipCries) && cry && !found && !follows
  const none = useApp((s) => s.settings.knownSkipMissing) && missing && !found && !follows
  const skipped = quiet || none
  if (!on) return null
  const now = found?.level ?? (skipped ? -1 : 0)
  const shortcuts = keys && (route === 'read' || route === 'watch' || route === 'studio')
  return (
    <div className="known-picker" role="group" aria-label="How well you know this word" data-no-scan>
      {KNOWN_LEVELS.map(({ level }) => {
        const name = knownName(names, level)
        // Where the level comes from is only told for the one that counts.
        const label = found && now === level ? `${name}. ${found.via ? `The same as ${found.via}` : SOURCE_NAMES[found.source]}` : skipped && level === -1 ? `${name}. ${quiet ? 'Cries are, by themselves' : 'No dictionary has it'}` : name
        return (
          <button key={level} type="button" data-known={markOf(level, true)} aria-pressed={now === level} aria-label={label} data-tip={label} data-shortcut={shortcuts ? keyFor(level) : undefined}
            onClick={() => void markWord(forms, found?.source === 'own' && !found.via && now === level ? null : level)}>{level === -1 ? <Ban size={15} aria-hidden /> : level}</button>
        )
      })}
    </div>
  )
}
