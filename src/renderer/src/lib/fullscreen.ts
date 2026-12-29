import { useEffect, useState } from 'react'
import { useApp } from '@/store/app'

export function useFullscreen(): [boolean, () => void] {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', f)
    return () => { document.removeEventListener('fullscreenchange', f); if (document.fullscreenElement) void document.exitFullscreen() }
  }, [])
  // The whole page, so that the dictionary and messages are seen there too.
  return [full, () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(useApp.getState().fail) }]
}
