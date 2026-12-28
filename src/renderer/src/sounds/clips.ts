import type { Clip } from '@/lib/lessons'

/** A real recording of a word that holds a sound, and which of its kana does. */
export interface SoundClip extends Clip { sound: string; at: number }
type Stored = Pick<SoundClip, 'sound' | 'file' | 'word' | 'kana' | 'at' | 'meaning' | 'gain' | 'times'>

export const soundLesson = (id: string) => `sound:${id}`

let clips: Promise<SoundClip[]> | undefined
export function loadSoundClips(): Promise<SoundClip[]> {
  clips ??= fetch(new URL('sounds/sounds.json', document.baseURI)).then(async (r) => {
    if (!r.ok) throw new Error('The sounds are missing from this build.')
    return ((await r.json()) as Stored[]).map((c) => ({ ...c, id: `sounds/${c.file}`, file: `../sounds/${c.file}`, accent: 0, source: 'kanjialive' as const, hop: 0.016, curve: [] }))
  }).catch((e) => { clips = undefined; throw e })
  return clips
}
