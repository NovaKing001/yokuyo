import { describe, expect, it } from 'vitest'
import type { MediaItem, Speaker, TakeMeta, VoiceMatch } from '../../src/shared/types'
import { closeness, describeVoice, isEmulating, profileOf, sameChannel, shiftTo, speakerOf, suggested } from '../../src/renderer/src/lib/speakers'

const speaker = (id: string, mediaIds: string[], o: Partial<Speaker> = {}): Speaker => ({ id, name: id, mediaIds, emulate: true, voices: {}, createdAt: 0, ...o })
const item = (id: string, channel?: string) => ({ id, title: id, source: channel ? { type: 'youtube', url: '', videoId: id, channel } : { type: 'local', path: id } }) as MediaItem
const take = (mediaId: string, voice?: Partial<VoiceMatch>, part?: TakeMeta['part']) => ({ mediaId, part, voice: voice && { score: 50, height: 0, shift: 0, pace: 1, ...voice } }) as TakeMeta

describe('followed speakers', () => {
  const yui = speaker('yui', ['a', 'b'], { voices: { a: { hz: 200, range: 8, voiced: 60 }, b: { hz: 210, range: 10, voiced: 60 } } }), ken = speaker('ken', ['c'], { emulate: false })
  it('have a switch of their own', () => {
    expect(speakerOf([yui, ken], 'b')).toBe(yui)
    expect(isEmulating([yui, ken], { emulate: false }, 'a')).toBe(true)
    expect(isEmulating([yui, ken], { emulate: true }, 'c')).toBe(false)
    expect(isEmulating([yui, ken], { emulate: true }, 'other')).toBe(true)
  })
  it('have one voice out of all their recordings', () => {
    expect(profileOf(yui)!.hz).toBeCloseTo(205, 0)
    expect(profileOf(ken)).toBeNull()
  })
  it('are recognized by their channel', () => {
    const items = [item('a', 'Yui TV'), item('c'), item('d', 'Yui TV'), item('e', 'Other')]
    expect(sameChannel([yui, ken], items, items[2])).toBe(yui)
    expect(sameChannel([yui, ken], items, items[3])).toBeUndefined()
    expect(suggested([yui, ken], items, yui).map((m) => m.id)).toEqual(['d'])
  })
  it('are copied an octave lower by a deep voice, unless their real height is wanted', () => {
    expect(shiftTo(210, 112, 'auto')).toBe(-12)
    expect(shiftTo(130, 112, 'auto')).toBe(0)
    expect(shiftTo(210, 112, 'exact')).toBe(0)
    expect(shiftTo(210, 0, 'auto')).toBeUndefined()
  })
  it('show how close the latest whole lines came, and whether that is better than before', () => {
    const takes = [...Array.from({ length: 20 }, () => take('a', { score: 80, height: -1 })), ...Array.from({ length: 8 }, () => take('b', { score: 60, height: -4 })), take('c', { score: 0 }), take('a'), take('a', { score: 0 }, { from: 0, to: 0 })]
    expect(closeness(yui, takes)).toMatchObject({ count: 28, before: 60, now: { score: 80, height: -1 } })
    expect(closeness(yui, takes.slice(0, 22))!.before).toBeUndefined()
    expect(closeness(ken, [])).toBeNull()
  })
  it('are compared in plain words', () => {
    expect(describeVoice({ height: -3.2, range: 0.6, pace: 1.2 })).toEqual([
      { name: 'Height', good: false, text: '3 semitones too low' }, { name: 'Range', good: false, text: '40% narrower' }, { name: 'Pace', good: false, text: '20% faster' }])
    expect(describeVoice({ height: 0.3, pace: 0.99 })).toEqual([{ name: 'Height', good: true, text: 'the same' }, { name: 'Pace', good: true, text: 'the same' }])
  })
})
