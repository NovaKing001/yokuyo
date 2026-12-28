import { expect, it } from 'vitest'
import type { MediaItem, SubtitleTrack } from '@shared/types'
import { pickTrack } from '@/studio/controller'

const track = (id: string, lang: string): SubtitleTrack => ({ id, lang, label: '', origin: 'local', offsetMs: 0, cueCount: 1 }) as SubtitleTrack
const item = (subtitles: SubtitleTrack[], activeSubtitleId?: string) => ({ subtitles, activeSubtitleId }) as MediaItem

it('practices Japanese subtitles, and others only when they were chosen', () => {
  const en = track('e', 'en'), ja = track('j', 'ja-JP'), unknown = track('u', 'und')
  expect(pickTrack(item([en, ja]))).toBe(ja)
  expect(pickTrack(item([en, unknown]))).toBe(unknown)
  expect(pickTrack(item([en]))).toBeUndefined()
  expect(pickTrack(item([en, ja], 'e'))).toBe(en)
})
