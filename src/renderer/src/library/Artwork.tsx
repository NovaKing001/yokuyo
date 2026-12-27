import { useState } from 'react'
import type { MediaItem } from '@shared/types'

/** Thumbnail, or for audio a small ribbon that is always the same for the same item. */
export function Artwork({ item }: { item: MediaItem }) {
  const [broken, setBroken] = useState(false)
  if (item.thumbUrl && !broken) return <span className="artwork"><img src={item.thumbUrl} alt="" loading="lazy" onError={() => setBroken(true)} /></span>
  let h = 2166136261
  for (const c of item.id + item.title) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  const ys = Array.from({ length: 6 }, (_, i) => 14 + (((h >>> (i * 5)) & 31) / 31) * 26)
  const d = ys.map((y, i) => {
    const x = 6 + i * 16.8
    if (!i) return `M${x} ${y.toFixed(1)}`
    return `C${x - 8.4} ${ys[i - 1].toFixed(1)} ${x - 8.4} ${y.toFixed(1)} ${x} ${y.toFixed(1)}`
  }).join('')
  return <span className="artwork artwork-ribbon"><svg viewBox="0 0 96 54" aria-hidden><path d={d} /></svg></span>
}
