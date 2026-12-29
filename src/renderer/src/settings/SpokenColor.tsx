import { useEffect, useState } from 'react'
import { Button } from '@/components/ui'
import { applySpokenColor, resolved } from '@/known/colors'
import { useApp } from '@/store/app'

/** The color that words fill with while the original says them, in Watch and Practice. */
export function SpokenColor() {
  const own = useApp((s) => s.settings.spokenColor)
  const theme = useApp((s) => s.settings.theme)
  const set = useApp((s) => s.set)
  const [usual, setUsual] = useState('#888888')
  useEffect(() => {
    if (own) return
    // A moment later, once the page has the colors of this theme.
    const f = requestAnimationFrame(() => setUsual(resolved('var(--original-text)') ?? '#888888'))
    return () => cancelAnimationFrame(f)
  }, [own, theme])
  // The words follow the picker at once, the setting is written when it comes to rest.
  const [trying, setTrying] = useState<string | null>(null)
  useEffect(() => {
    if (trying === null) return
    applySpokenColor(trying)
    const t = setTimeout(() => { setTrying(null); void set({ spokenColor: trying }) }, 250)
    return () => clearTimeout(t)
  }, [trying, set])
  return (
    <div className="spoken-color">
      <label>
        <input type="color" value={trying ?? (own || usual)} onChange={(e) => setTrying(e.target.value)} />
        <span><span>Color of spoken words</span><small>In Watch and Practice. Where it would be hard to read, it is shown a little lighter or darker. Your own voice keeps its color.</small></span>
      </label>
      {own && <Button onClick={() => { setTrying(null); void set({ spokenColor: '' }) }}>Back to the theme’s color</Button>}
    </div>
  )
}
