import { describe, expect, it, vi } from 'vitest'
import { mergeSettings } from '../../src/main/settings'
import { liveShortcuts } from '../../src/renderer/src/lib/parts'
import { useApp } from '../../src/renderer/src/store/app'
import { DEFAULT_SETTINGS } from '../../src/shared/defaults'
import { changeWants, pageOn, PART_IDS, PARTS, partOn, switchPart, WANT_IDS, wantsOf } from '../../src/shared/parts'
import { SHORTCUT_IDS } from '../../src/shared/shortcuts'
import type { Settings } from '../../src/shared/types'

const without = (...ids: (typeof PART_IDS)[number][]) => ids.reduce<Settings>((s, id) => ({ ...s, ...switchPart(s, id, false) }), DEFAULT_SETTINGS)

describe('the parts of the app', () => {
  it('are all there at first, but for Jellyfin, which always had to be switched on', () => {
    expect(PART_IDS.filter((id) => !partOn(DEFAULT_SETTINGS, id))).toEqual(['jellyfin'])
  })
  it('switch off and on again, each alone, with nothing else changed', () => {
    for (const id of PART_IDS) {
      const off = without(id)
      expect(PART_IDS.filter((p) => !partOn(off, p)).filter((p) => p !== 'jellyfin' || id === 'jellyfin'), id).toEqual([id])
      const on = { ...off, ...switchPart(off, id, true) }
      expect(on, id).toEqual({ ...DEFAULT_SETTINGS, ...(id === 'jellyfin' ? { jellyfin: true } : {}) })
      expect(switchPart(off, id, false), id).toEqual(PARTS[id].setting ? { [PARTS[id].setting!]: false } : { partsOff: [id] })
    }
  })
  it('keep the settings of older versions, where Watch and the loop list may be off already', () => {
    const old = mergeSettings({ onboarded: true, watchMode: false, playlist: false, jellyfin: true })
    expect(PART_IDS.filter((id) => !partOn(old, id))).toEqual(['playlist', 'watch'])
    expect(old.partsOff).toEqual([])
  })
  it('that are new in a later version are on for somebody who has others off, and a name from a later version is kept', () => {
    const s = mergeSettings({ partsOff: ['review', 'karaoke-night', 'review', 7, ''] })
    expect(s.partsOff).toEqual(['review', 'karaoke-night'])
    expect(partOn(s, 'review')).toBe(false)
    expect(partOn(s, 'speakers')).toBe(true)
    expect(switchPart(s, 'review', true)).toEqual({ partsOff: ['karaoke-night'] })
  })
  it('survive a broken file and a change of something else', () => {
    for (const bad of [null, 'review', { review: true }, 3]) expect(mergeSettings({ partsOff: bad }).partsOff).toEqual([])
    expect(mergeSettings(mergeSettings({ partsOff: ['say'] }), { volume: 0.5 }).partsOff).toEqual(['say'])
    // replaced whole, or a part could never come back
    expect(mergeSettings(mergeSettings({ partsOff: ['say'] }), { partsOff: [] }).partsOff).toEqual([])
  })
  it('never include the library, practice or Settings', () => {
    const none = without(...PART_IDS)
    for (const page of ['library', 'studio', 'settings']) expect(pageOn(none, page)).toBe(true)
    for (const id of PART_IDS) if (id !== 'popup') expect(pageOn(none, id), id).toBe(false)
  })
  it('leave the page of the lessons while the sounds on it are there', () => {
    expect(pageOn(without('lessons'), 'lessons')).toBe(true)
    expect(pageOn(without('sounds'), 'lessons')).toBe(true)
    expect(pageOn(without('sounds', 'lessons'), 'lessons')).toBe(false)
  })
  it('take their shortcuts with them, and only theirs', () => {
    expect(liveShortcuts(DEFAULT_SETTINGS)).toEqual(SHORTCUT_IDS)
    const gone = (...ids: Parameters<typeof without>) => { const live = liveShortcuts(without(...ids)); return SHORTCUT_IDS.filter((id) => !live.includes(id)) }
    expect(gone('dictionary')).toEqual(['search'])
    expect(gone('playlist')).toEqual(['addToList'])
    expect(gone('sounds')).toEqual(['kana', 'mouth'])
    expect(gone('review')).toEqual([])
    expect(gone(...PART_IDS)).not.toContain('play')
  })
})

describe('the wants of the welcome page', () => {
  const after = (s: Settings, to: Parameters<typeof changeWants>[2], from = wantsOf(s), before = s): Settings => ({ ...s, ...changeWants(s, from, to, before) })
  const off = (s: Settings) => PART_IDS.filter((id) => !partOn(s, id))
  it('leave only what one of them needs, and what helps with all', () => {
    expect(wantsOf(DEFAULT_SETTINGS)).toEqual(WANT_IDS)
    expect(changeWants(DEFAULT_SETTINGS, WANT_IDS, WANT_IDS, DEFAULT_SETTINGS)).toEqual({})
    expect(off(after(DEFAULT_SETTINGS, ['watch']))).toEqual(['review', 'books', 'playlist', 'lessons', 'sounds', 'say', 'speakers', 'progress', 'jellyfin', 'asbplayer'])
    expect(off(after(DEFAULT_SETTINGS, ['speak']))).toEqual(['books', 'watch', 'jellyfin'])
    expect(PART_IDS.filter((id) => partOn(after(DEFAULT_SETTINGS, ['read']), id))).toEqual(['books', 'dictionary', 'popup', 'github', 'help'])
    for (const w of WANT_IDS) expect(wantsOf(after(DEFAULT_SETTINGS, [w]))).toEqual([w])
  })
  it('never touch a part that was turned off by itself while its want stays', () => {
    const s = without('playlist', 'jimaku', 'dictionary')
    expect(changeWants(s, wantsOf(s), wantsOf(s), s)).toEqual({})
    expect(off(after(s, ['watch', 'speak']))).toEqual(['books', 'playlist', 'dictionary', 'jellyfin', 'jimaku'].sort((a, b) => PART_IDS.indexOf(a as never) - PART_IDS.indexOf(b as never)))
  })
  it('bring back what was there when somebody changes their mind on the way', () => {
    const s: Settings = { ...without('playlist'), jellyfin: true }
    const some = after(s, ['read'])
    expect(some.jellyfin).toBe(false)
    expect(off(after(some, WANT_IDS, ['read'], s))).toEqual(['playlist'])
  })
  it('bring all of a want that had nothing, but Jellyfin only with its sign-in', () => {
    const s = after(DEFAULT_SETTINGS, ['read'])
    expect(off(after(s, WANT_IDS))).toEqual(['jellyfin'])
  })
})

describe('getting around with parts switched off', () => {
  it('leads to the library where a page is gone, also from the page itself', async () => {
    vi.stubGlobal('window', { yokuyo: { settings: { set: async (patch: Partial<Settings>) => mergeSettings(useApp.getState().settings, patch) } } })
    const { go, set } = useApp.getState()
    go({ name: 'review' })
    expect(useApp.getState().route).toEqual({ name: 'review' })
    await set(switchPart(useApp.getState().settings, 'review', false))
    expect(useApp.getState().route).toEqual({ name: 'library' })
    go({ name: 'settings' })
    go({ name: 'review' })
    expect(useApp.getState().route).toEqual({ name: 'library' })
    await set(switchPart(useApp.getState().settings, 'review', true))
    go({ name: 'review' })
    expect(useApp.getState().route).toEqual({ name: 'review' })
    vi.unstubAllGlobals()
  })
})
