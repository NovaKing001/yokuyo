import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { PART_IDS, practicePages, switchPart } from '@shared/parts'
import type { Settings } from '@shared/types'
import { fits, wordsOf } from '../../src/renderer/src/settings/find'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '../../src/renderer/src/settings/sections'

const without = (...ids: (typeof PART_IDS)[number][]) => ids.reduce<Settings>((s, id) => ({ ...s, ...switchPart(s, id, false) }), DEFAULT_SETTINGS)

describe('the sections of Settings', () => {
  it('are each in one group, with one name', () => {
    const ids = SETTINGS_SECTIONS.map(([id]) => id)
    const names = SETTINGS_SECTIONS.map(([, name]) => name)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
    expect(SETTINGS_GROUPS.flatMap(([, list]) => list.map(([id]) => id))).toEqual(ids)
  })
  it('are found by every link in the app', () => {
    const ids: string[] = SETTINGS_SECTIONS.map(([id]) => id)
    for (const file of ['playlist/PlaylistPage.tsx', 'studio/Studio.tsx', 'watch/Watch.tsx', 'popup/PopupLayer.tsx', 'anki/mine.ts']) {
      const links = [...readFileSync(`src/renderer/src/${file}`, 'utf8').matchAll(/section: '(\w+)'/g)].map((m) => m[1])
      expect(links.length, file).toBeGreaterThan(0)
      for (const l of links) expect(ids, file).toContain(l)
    }
  })
})

describe('searching the settings', () => {
  it('takes the words in any order, whatever their case or width', () => {
    expect(fits('Pause while I point at the subtitles', wordsOf('  SUBTITLES pause '))).toBe(true)
    expect(fits('Pause while I point at the subtitles', wordsOf('pause anki'))).toBe(false)
    expect(fits('AnkiConnect address', wordsOf('ａｎｋｉ'))).toBe(true)
    expect(wordsOf('   ')).toEqual([])
  })
})

describe('the pages of Practice', () => {
  it('are only those that are switched on', () => {
    expect(practicePages(DEFAULT_SETTINGS)).toEqual(['review', 'playlist', 'lessons', 'say', 'speakers'])
    expect(practicePages(without('review', 'say'))).toEqual(['playlist', 'lessons', 'speakers'])
    // the sounds are a tab of the lessons
    expect(practicePages(without('review', 'playlist', 'lessons', 'say', 'speakers'))).toEqual(['lessons'])
    expect(practicePages(without(...PART_IDS))).toEqual([])
  })
})
