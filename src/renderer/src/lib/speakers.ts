import type { EmulateHeight, MediaItem, Settings, Speaker, TakeMeta, VoiceMatch, VoiceProfile } from '@shared/types'
import { joinProfiles, octaveShift } from '@engine/core/voice'
import { median } from './geometry'

const VOICE_KEY = 'yokuyo.voiceHz'
/** The learner's usual height, remembered from their takes; 0 while it is unknown. */
export const learnerHz = (): number => Number(localStorage.getItem(VOICE_KEY)) || 0
export const rememberLearnerHz = (hz: number): void => localStorage.setItem(VOICE_KEY, hz.toFixed(1))

export const speakerOf = (speakers: Speaker[], mediaId: string): Speaker | undefined => speakers.find((s) => s.mediaIds.includes(mediaId))
/** A followed speaker has a switch of their own, so that their videos are always ready to be copied. */
export const isEmulating = (speakers: Speaker[], settings: Pick<Settings, 'emulate'>, mediaId: string): boolean => speakerOf(speakers, mediaId)?.emulate ?? settings.emulate
export const profileOf = (s: Speaker): VoiceProfile | null => joinProfiles(Object.values(s.voices))

export const semitones = (hz: number, from: number): number => 12 * Math.log2(hz / from)
/** Whole octaves to stay away from a voice, in semitones; undefined when the learner's voice isn't known yet. */
export function shiftTo(theirs: number, mine: number, how: EmulateHeight): number | undefined {
  if (how === 'exact') return 0
  return theirs > 0 && mine > 0 ? octaveShift(semitones(mine, theirs)) : undefined
}

export const channelOf = (m: MediaItem): string | undefined => (m.source.type === 'youtube' ? m.source.channel : undefined)
/** The speaker whose other videos come from the same channel. */
export function sameChannel(speakers: Speaker[], items: MediaItem[], item: MediaItem): Speaker | undefined {
  const channel = channelOf(item)
  return channel ? speakers.find((s) => items.some((m) => m.id !== item.id && s.mediaIds.includes(m.id) && channelOf(m) === channel)) : undefined
}
/** Media from the speaker's channels that nobody has been named for. */
export function suggested(speakers: Speaker[], items: MediaItem[], speaker: Speaker): MediaItem[] {
  const channels = new Set(items.filter((m) => speaker.mediaIds.includes(m.id)).map(channelOf).filter(Boolean))
  return items.filter((m) => channels.has(channelOf(m)) && !speakerOf(speakers, m.id))
}

const steps = (n: number) => `${n} semitone${n === 1 ? '' : 's'}`
/** Each measure in a few words, and whether it is close enough to leave alone. */
export function describeVoice(v: Pick<VoiceMatch, 'height' | 'range' | 'pace'>): { name: string; text: string; good: boolean }[] {
  const st = Math.round(Math.abs(v.height))
  const near = Math.abs(v.height) < 2
  const pace = Math.round(Math.abs(v.pace - 1) * 100)
  const range = v.range === undefined ? 0 : Math.round(Math.abs(v.range - 1) * 100)
  return [
    { name: 'Height', good: near, text: st < 1 ? 'the same' : `${steps(st)} ${near ? (v.height > 0 ? 'higher' : 'lower') : v.height > 0 ? 'too high' : 'too low'}` },
    ...(v.range === undefined ? [] : [{ name: 'Range', good: v.range > 0.75 && v.range < 1.4, text: range < 8 ? 'the same' : `${range}% ${v.range > 1 ? 'wider' : 'narrower'}` }]),
    { name: 'Pace', good: v.pace > 0.88 && v.pace < 1.14, text: pace < 4 ? 'the same' : `${pace}% ${v.pace > 1 ? 'faster' : 'slower'}` },
  ]
}

/** Takes that say something about a habit, at each end of a comparison. */
const FEW = 5
const SPAN = 20
export interface Closeness { count: number; now: VoiceMatch; /** average score of the takes before those of `now`; absent when there are too few */ before?: number }
/** How close the latest takes come to a speaker; `takes` are newest first. */
export function closeness(speaker: Speaker, takes: TakeMeta[]): Closeness | null {
  const all = takes.filter((t) => speaker.mediaIds.includes(t.mediaId) && !t.part).flatMap((t) => (t.voice ? [t.voice] : []))
  if (!all.length) return null
  const now = all.slice(0, SPAN)
  const before = all.slice(SPAN, 2 * SPAN)
  const ranges = now.flatMap((v) => (v.range === undefined ? [] : [v.range]))
  const mean = (list: VoiceMatch[]) => list.reduce((a, v) => a + v.score, 0) / list.length
  return {
    count: all.length, ...(before.length >= FEW ? { before: mean(before) } : {}),
    now: { score: mean(now), height: median(now.map((v) => v.height)), shift: now[0].shift, pace: median(now.map((v) => v.pace)), ...(ranges.length ? { range: median(ranges) } : {}) },
  }
}
