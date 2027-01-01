import { useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { Plus, RotateCcw, X } from 'lucide-react'
import { SHORTCUTS, setShortcut, shortcutUsing, type ShortcutId, type ShortcutScreen } from '@shared/shortcuts'
import { Button, Dialog, IconButton } from '@/components/ui'
import { isModifier, keyName, keyOf, modifierOf, useScreenShortcuts, useShortcutKeys } from '@/lib/shortcuts'
import { waitForButtons } from '@/lib/mouse'
import { useLiveShortcuts } from '@/lib/parts'
import { isMac } from '@/lib/system'
import { useApp } from '@/store/app'

const MAX_KEYS = 4
/** Taken by the window itself, which would act on them as well. */
const WINDOW_KEYS_MAC = /^Ctrl\+[HMW]$/
const WINDOW_KEYS = /^(F11|Ctrl\+([QCVXAZY0-]|Plus|=|Shift\+[ZI])|Meta\+.*)$/

/** `at`: which of its keys is being replaced; one past the last adds a key. */
type Editing = { id: ShortcutId; at: number; key?: string; problem?: string }

function Rows({ ids }: { ids: ShortcutId[] }) {
  const custom = useApp((s) => s.settings.shortcuts)
  const set = useApp((s) => s.set)
  const now = useShortcutKeys()
  const [editing, setEditing] = useState<Editing | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const save = (id: ShortcutId, keys: string[]) => {
    void set({ shortcuts: setShortcut(useApp.getState().settings.shortcuts, id, keys) })
    setEditing(null)
    // The button that had the focus may be gone.
    requestAnimationFrame(() => { if (document.activeElement === document.body) list.current?.querySelector<HTMLElement>(`[data-id="${id}"] button`)?.focus({ preventScroll: true }) })
  }
  const withKey = (id: ShortcutId, at: number, key: string) => { const keys = [...now[id]]; keys[at] = key; return keys }
  const waiting = !!editing && !editing.key
  const pressed = useRef<(key: string) => void>(() => {})
  pressed.current = (key) => {
    if (!editing) return
    const { id, at } = editing
    if (WINDOW_KEYS.test(key) || (isMac() && WINDOW_KEYS_MAC.test(key))) return setEditing({ id, at, problem: `${keyName(key)} belongs to the window or to copying text. Press another one.` })
    if (shortcutUsing(custom, id, key)) return setEditing({ id, at, key })
    save(id, withKey(id, at, key))
  }
  const alone = !!editing && !!SHORTCUTS[editing.id].modifier
  useEffect(() => {
    if (!waiting) return
    let modifier: string | null = null
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return setEditing(null)
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (isModifier(e)) { modifier = modifierOf(e); return }
      modifier = null
      const key = keyOf(e)
      if (key) pressed.current(key)
      else setEditing((x) => x && { ...x, problem: 'This key can’t be used by itself. Press another one.' })
    }
    const up = (e: KeyboardEvent) => {
      // Space and Enter would press the button that has the focus.
      e.preventDefault()
      e.stopImmediatePropagation()
      if (alone && modifier && modifierOf(e) === modifier) pressed.current(modifier)
      modifier = null
    }
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.is-editing')) setEditing(null) }
    waitForButtons(true)
    addEventListener('keydown', down, true)
    addEventListener('keyup', up, true)
    addEventListener('pointerdown', away)
    return () => { waitForButtons(false); removeEventListener('keydown', down, true); removeEventListener('keyup', up, true); removeEventListener('pointerdown', away) }
  }, [waiting, alone])

  return (
    <div className="shortcuts" ref={list}>
      {ids.map((id) => {
        const { label, hint } = SHORTCUTS[id]
        const keys = now[id]
        const edit = editing?.id === id ? editing : null
        const taken = edit?.key ? shortcutUsing(custom, id, edit.key) : undefined
        const changed = keys.length !== SHORTCUTS[id].keys.length || keys.some((k, i) => k !== SHORTCUTS[id].keys[i])
        return (
          <div key={id} data-id={id} className={`shortcut ${edit ? 'is-editing' : ''}`} role="group" aria-label={label}>
            <span className="shortcut-what">{label}{hint && <small>{hint}</small>}</span>
            <span className="shortcut-keys">
              {changed && !edit && <IconButton className="shortcut-small" label={`Back to ${SHORTCUTS[id].keys.map(keyName).join(', ') || 'no key'}`} onClick={() => save(id, SHORTCUTS[id].keys)}><RotateCcw size={15} /></IconButton>}
              {keys.map((k, i) => (
                <button key={k} type="button" className="key" data-tip={edit ? undefined : 'Change this key'} aria-pressed={edit?.at === i} aria-label={`${keyName(k)}. Change this key`} onClick={() => setEditing({ id, at: i })}>
                  <kbd>{edit?.at === i ? (edit.key ? keyName(edit.key) : '…') : keyName(k)}</kbd>
                </button>
              ))}
              {edit?.at === keys.length ? <kbd className="key-new">{edit.key ? keyName(edit.key) : '…'}</kbd>
                : !edit && keys.length === 0 ? <button type="button" className="key key-none" onClick={() => setEditing({ id, at: 0 })}>Set a key</button>
                  : !edit && keys.length < MAX_KEYS && <IconButton className="shortcut-small" label="Add another key" onClick={() => setEditing({ id, at: keys.length })}><Plus size={16} /></IconButton>}
            </span>
            {edit && (
              <div className="shortcut-edit">
                <p role="status">{taken ? <>{keyName(edit.key!)} is used for “{SHORTCUTS[taken].label}”.</> : edit.problem ?? 'Press the new key or mouse button, alone or with Ctrl, Alt or Shift.'}</p>
                {taken && <Button variant="solid" autoFocus onClick={() => save(id, withKey(id, edit.at, edit.key!))}>Use it here instead</Button>}
                {!taken && edit.at < keys.length && <Button onClick={() => save(id, keys.filter((_, i) => i !== edit.at))}><X size={15} aria-hidden />Remove {keyName(keys[edit.at])}</Button>}
                <Button variant="plain" onClick={() => setEditing(null)}>Cancel</Button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function ResetAll() {
  const { settings, set, toast } = useApp()
  const before = settings.shortcuts
  if (!Object.keys(before).length) return null
  return <Button onClick={() => { void set({ shortcuts: {} }); toast('All shortcuts are back to their defaults', 'info', { label: 'Undo', run: () => void set({ shortcuts: before }) }) }}><RotateCcw size={16} aria-hidden />Back to the defaults</Button>
}

export function ShortcutSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const ids = useLiveShortcuts()
  return (
    <Section id="shortcuts" title="Shortcuts">
      <p>Click a key to change it. The side buttons and the middle button of a mouse work too. A shortcut can have several keys, or none. The same key can do different things on different screens.</p>
      {[...new Set(ids.map((id) => SHORTCUTS[id].group))].map((group) => (
        <div key={group} className="shortcut-group"><h3>{group}</h3><Rows ids={ids.filter((id) => SHORTCUTS[id].group === group)} /></div>
      ))}
      <ResetAll />
    </Section>
  )
}

/** What the keys of one screen do, and the place to change them without leaving it. */
export function ShortcutsDialog({ screen, onClose }: { screen: ShortcutScreen; onClose: () => void }) {
  const live = useLiveShortcuts()
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} className="dialog-shortcuts">
      <p className="quiet">Click a key to change it. Mouse side buttons work too.</p>
      <Rows ids={useScreenShortcuts(screen).filter((id) => live.includes(id))} />
      <ResetAll />
    </Dialog>
  )
}
