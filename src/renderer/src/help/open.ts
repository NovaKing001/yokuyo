import { useEffect, useState } from 'react'
import { partOn } from '@shared/parts'
import { useApp } from '@/store/app'

/** Opens the help page that quotes this message; undefined when none does. The pages are only loaded once something went wrong. */
export async function helpWith(message: string): Promise<(() => void) | undefined> {
  if (!partOn(useApp.getState().settings, 'help')) return
  const { helpFor } = await import('./docs')
  const found = helpFor(message)
  return found && (() => {
    const { route, go } = useApp.getState()
    go({ name: 'help', ...found, back: route.name === 'help' ? route.back : route })
  })
}

export function useHelpWith(message: string | undefined): (() => void) | undefined {
  const [open, setOpen] = useState<(() => void) | undefined>()
  useEffect(() => {
    let live = true
    setOpen(undefined)
    if (message) helpWith(message).then((f) => { if (live) setOpen(() => f) }, () => {})
    return () => { live = false }
  }, [message])
  return open
}
