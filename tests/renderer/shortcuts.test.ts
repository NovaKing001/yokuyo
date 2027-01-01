import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHORTCUTS, SHORTCUT_IDS, SHORTCUT_SCREENS, cleanShortcuts, setShortcut, shortcutKeys, shortcutUsing } from '../../src/shared/shortcuts'
import { keyName, keyOf } from '../../src/renderer/src/lib/shortcuts'

const press = (key: string, o: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'isComposing' | 'altGr', boolean>> = {}) =>
  keyOf({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, isComposing: false, ...o, getModifierState: () => !!o.altGr } as unknown as KeyboardEvent)

describe('the list of shortcuts', () => {
  it('has no key twice on one screen', () => {
    for (const screen of SHORTCUT_SCREENS) {
      const keys = SHORTCUT_IDS.filter((id) => SHORTCUTS[id].screens.includes(screen)).flatMap((id) => SHORTCUTS[id].keys)
      expect(keys.filter((k, i) => keys.indexOf(k) !== i), screen).toEqual([])
    }
  })
})

describe('changing shortcuts', () => {
  it('moves a key and gives it back when the change is undone', () => {
    const custom = setShortcut({}, 'loop', ['R'])
    expect(custom).toEqual({ loop: ['R'] })
    expect(shortcutKeys(custom).main).toEqual([])
    expect(setShortcut(custom, 'loop', ['L'])).toEqual({})
    // the default takes its key back from the shortcut that had it
    const back = setShortcut(custom, 'main', ['R'])
    expect(shortcutKeys(back)).toMatchObject({ main: ['R'], loop: [] })
  })
  it('lets two screens use the same key for different things', () => {
    expect(shortcutUsing({}, 'mute', 'M')).toBeUndefined()
    expect(shortcutUsing({}, 'kana', 'M')).toBe('mouth')
    expect(shortcutKeys(setShortcut({}, 'search', ['R'])).main).toEqual(['R'])
  })
  it('allows none and several', () => {
    const custom = setShortcut(setShortcut({}, 'mute', []), 'loop', ['L', 'Ctrl+L'])
    expect(shortcutKeys(custom)).toMatchObject({ mute: [], loop: ['L', 'Ctrl+L'] })
  })
  it('survives a broken settings file', () => {
    expect(cleanShortcuts(null)).toEqual({})
    expect(cleanShortcuts(['R'])).toEqual({})
    expect(cleanShortcuts({ loop: 'R', mute: [1, 'Q', 'Q', ''], later: ['P'] })).toEqual({ mute: ['Q'], later: ['P'] })
    expect(() => shortcutKeys({ later: ['P'] })).not.toThrow()
  })
})

describe('pressed keys', () => {
  it('are written the same way as in the list', () => {
    expect(press('r')).toBe('R')
    expect(press(' ')).toBe('Space')
    expect(press('?', { shiftKey: true })).toBe('?')
    expect(press('k', { ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+K')
    expect(press('+', { shiftKey: true })).toBe('Plus')
    expect(press('[', { ctrlKey: true, altKey: true, altGr: true })).toBe('[')
    expect(press('Dead')).toBeNull()
    expect(press('a', { isComposing: true })).toBeNull()
    expect(press('Shift', { shiftKey: true })).toBeNull()
  })
  it('can be mouse buttons', () => {
    expect(press('MouseBack')).toBe('MouseBack')
    expect(press('MouseForward', { ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+MouseForward')
    expect(keyName('Ctrl+MouseBack')).toBe('Ctrl + Mouse back')
    expect(shortcutKeys(setShortcut({}, 'back', ['ArrowLeft', 'MouseBack'])).back).toEqual(['ArrowLeft', 'MouseBack'])
  })
  it('have readable names', () => {
    expect([keyName('Escape'), keyName('Ctrl+Plus'), keyName('Shift+ArrowLeft')]).toEqual(['Esc', 'Ctrl + +', 'Shift + ←'])
  })
})

describe('on a Mac', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('Command does what Ctrl does elsewhere', () => {
    vi.stubGlobal('window', { yokuyo: { platform: 'darwin' } })
    expect(press(',', { metaKey: true })).toBe('Ctrl+,')
    expect(press(',', { ctrlKey: true })).toBe('Meta+,')
    expect(keyName('Ctrl+Z')).toBe('⌘ + Z')
    expect(keyName('Alt+Z')).toBe('Option + Z')
    vi.stubGlobal('window', { yokuyo: { platform: 'win32' } })
    expect(press(',', { ctrlKey: true })).toBe('Ctrl+,')
    expect(keyName('Ctrl+Z')).toBe('Ctrl + Z')
  })
})
