import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import model from '../../src/engine/core/onset-model.json'
import { CONSONANTS, HARD, HEARD, MANNERS, ONSET_TIP, PLACES, SOUNDS, soundById } from '../../src/renderer/src/lib/sounds'
import { keyStep, shapeAt } from '../../src/renderer/src/sounds/Mouth'

const clips = JSON.parse(readFileSync('public/sounds/sounds.json', 'utf8')) as { sound: string; file: string; kana: string[]; at: number; times: number[][] }[]

describe('the sounds', () => {
  it('each have a place on the chart, a picture and words', () => {
    for (const s of CONSONANTS) { expect(PLACES.some((p) => p.id === s.place), s.id).toBe(true); expect(MANNERS.some((m) => m.id === s.manner), s.id).toBe(true) }
    for (const s of SOUNDS) { expect(s.steps[keyStep(s.steps)], s.id).toBeDefined(); expect(clips.some((c) => c.sound === s.id), s.id).toBe(true) }
    HARD.forEach((id) => expect(soundById(id)).toBeDefined())
  })
  it('have clips that exist and fit their kana', () => {
    for (const c of clips) { expect(existsSync(`public/sounds/${c.file}`), c.file).toBe(true); expect(c.times).toHaveLength(c.kana.length); expect(soundById(c.sound), c.sound).toBeDefined(); expect(c.kana[c.at]).toBeTruthy() }
  })
  it('have a tip for everything the check can take them for', () => {
    for (const [id, m] of Object.entries(model)) for (const c of m.classes) { expect(HEARD[c], c).toBeTruthy(); if (c !== id) expect(ONSET_TIP[id as keyof typeof model]?.[c], `${id} heard as ${c}`).toBeTruthy() }
  })
  it('move through every step of a mouth', () => {
    const { steps } = soundById('ts'), seen = new Set<number>()
    for (let t = 0; t < 6000; t += 50) seen.add(shapeAt(steps, t).step)
    expect(seen.size).toBe(steps.length)
  })
})
