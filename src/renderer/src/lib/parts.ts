import { useMemo } from 'react'
import { PART_IDS, PARTS, partOn, type PartId } from '@shared/parts'
import { SHORTCUTS, SHORTCUT_IDS, type ShortcutId } from '@shared/shortcuts'
import type { Settings } from '@shared/types'
import { useApp } from '@/store/app'

export const usePart = (id: PartId): boolean => useApp((s) => partOn(s.settings, id))

/** The shortcuts that can do something: not those that belong to a part that is off. */
export function liveShortcuts(s: Settings): ShortcutId[] {
  const off = PART_IDS.filter((p) => !partOn(s, p)).map((p) => PARTS[p])
  return SHORTCUT_IDS.filter((id) => !off.some((p) => p.shortcuts?.includes(id)) && SHORTCUTS[id].screens.some((screen) => !off.some((p) => p.screens?.includes(screen))))
}
export const useLiveShortcuts = (): ShortcutId[] => {
  const settings = useApp((s) => s.settings)
  return useMemo(() => liveShortcuts(settings), [settings])
}
