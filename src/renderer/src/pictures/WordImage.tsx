import { useState } from 'react'
import type { WordPicture } from '@shared/types'
import { useApp } from '@/store/app'

/** The picture of a word. A click shows it large, or small again. */
export function WordImage({ word, src, from }: { word: string; src: string; from?: WordPicture['from'] }) {
  const wide = useApp((s) => s.settings.pictureSize === 'wide')
  const [other, setOther] = useState(false)
  const [gone, setGone] = useState(false)
  if (gone) return null
  const credit = [from?.title, from?.by, from?.license].filter(Boolean).join(', ')
  return (
    <button type="button" className="word-image" data-wide={wide !== other || undefined} data-no-scan aria-label={`Picture of ${word}`} aria-pressed={other} data-tip={credit || undefined} onClick={() => setOther(!other)}>
      <img src={src} alt="" draggable={false} onError={() => setGone(true)} />
    </button>
  )
}
export const pictureUrl = (p: Pick<WordPicture, 'file'>): string => `media://picture/${p.file}`
