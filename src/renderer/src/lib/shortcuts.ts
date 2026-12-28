import { useEffect, useMemo, useRef } from 'react'
import { SHORTCUTS, SHORTCUT_IDS, shortcutKeys, type CustomShortcuts, type ShortcutId, type ShortcutScreen } from '@shared/shortcuts'
import { dialogOpen, isTyping } from '@/lib/hooks'
import { useApp } from '@/store/app'

const MODIFIERS = ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta']
export const isModifier = (e: KeyboardEvent) => MODIFIERS.includes(e.key)

/** How a pressed key is written in SHORTCUTS and in the settings. Null for keys that can't be told apart, such as
 *  the accent keys that wait for a letter, and while an input method is composing. */
export function keyOf(e: KeyboardEvent): string | null {
  if (e.isComposing || isModifier(e) || ['Dead', 'Process', 'Unidentified', 'Compose'].includes(e.key)) return null
  const letter = e.key.length === 1 && e.key.toLowerCase() !== e.key.toUpperCase()
  // The sign says it all: ? is Shift and / on one keyboard and something else on another. The same goes for AltGr.
  const sign = e.key.length === 1 && !letter && e.key !== ' '
  const altGr = e.getModifierState('AltGraph')
  const name = e.key === ' ' ? 'Space' : e.key === '+' ? 'Plus' : letter ? e.key.toUpperCase() : e.key
  return [e.ctrlKey && !altGr && 'Ctrl', e.altKey && !altGr && 'Alt', e.metaKey && 'Meta', e.shiftKey && !sign && 'Shift', name].filter(Boolean).join('+')
}

/** Shift, Ctrl or Alt pressed alone, for shortcuts that allow it. */
export const modifierOf = (e: KeyboardEvent): string | null => ({ Shift: 'Shift', Control: 'Ctrl', Alt: 'Alt' })[e.key] ?? null

const NAMES: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Plus: '+', PageUp: 'Page Up', PageDown: 'Page Down', Delete: 'Del', Meta: 'Super' }
export const keyName = (key: string) => key.split('+').map((k) => NAMES[k] ?? k).join(' + ')

let last: { custom: CustomShortcuts; keys: Record<ShortcutId, string[]> } | undefined
const current = (custom: CustomShortcuts) => (last?.custom === custom ? last : (last = { custom, keys: shortcutKeys(custom) })).keys

export const useShortcutKeys = () => current(useApp((s) => s.settings.shortcuts))
/** The first key of a shortcut as it is shown, or '' when it has none. */
export const shortcutName = (id: ShortcutId) => { const [k] = current(useApp.getState().settings.shortcuts)[id]; return k ? keyName(k) : '' }
/** The same, for text that has to follow a change. */
export const useShortcutName = (id: ShortcutId) => { const [k] = useShortcutKeys()[id]; return k ? keyName(k) : '' }

/** What a pressed key does on this screen. Shift with a key that has no Shift of its own counts as the key alone. */
export function shortcutOf(e: KeyboardEvent, screen: ShortcutScreen): ShortcutId | undefined {
  const key = keyOf(e)
  if (!key) return undefined
  const keys = current(useApp.getState().settings.shortcuts)
  const find = (k: string) => SHORTCUT_IDS.find((id) => SHORTCUTS[id].screens.includes(screen) && keys[id].includes(k))
  return find(key) ?? (e.shiftKey ? find(key.replace('Shift+', '')) : undefined)
}

/** Whether a pressed key belongs to this shortcut, for what listens outside of a screen. */
export const isShortcut = (id: ShortcutId, e: KeyboardEvent) => { const key = keyOf(e); return !!key && current(useApp.getState().settings.shortcuts)[id].includes(key) }

/** For something that happens while Shift, Ctrl or Alt is held, in pointer events too. */
export const holds = (id: ShortcutId, e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean }) =>
  current(useApp.getState().settings.shortcuts)[id].some((k) => (k === 'Shift' && e.shiftKey) || (k === 'Ctrl' && e.ctrlKey) || (k === 'Alt' && e.altKey))

/** Return false from an action to leave the key to the browser. */
export type ShortcutActions = Partial<Record<ShortcutId, (e: KeyboardEvent) => unknown>>

/** The shortcuts of a screen, for as long as it is shown. `overButtons`: they come before what a focused button does. */
export function useShortcuts(screen: ShortcutScreen, actions: ShortcutActions, { overButtons = false } = {}) {
  const latest = useRef(actions)
  latest.current = actions
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || dialogOpen()) return
      // A focused button or option does its own thing with Space, Enter and the arrows.
      const el = e.target as HTMLElement
      if (!overButtons && (e.key === ' ' || e.key === 'Enter') && el.matches?.('button, summary, a, [role=button], input') && el.matches(':focus-visible')) return
      if (e.key.startsWith('Arrow') && el.matches?.('input[type=radio], input[type=range]:not(.timeline input), [role=separator]')) return
      const id = shortcutOf(e, screen)
      const act = id && latest.current[id]
      if (!act) return
      if (e.repeat && !SHORTCUTS[id].repeat) return e.preventDefault()
      if (act(e) !== false) e.preventDefault()
    }
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [screen, overButtons])
}

/** Ids of one screen, in the order of the list. */
export const useScreenShortcuts = (screen: ShortcutScreen) => useMemo(() => SHORTCUT_IDS.filter((id) => SHORTCUTS[id].screens.includes(screen)), [screen])
