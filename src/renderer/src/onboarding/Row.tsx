import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui'

/** Something to connect, with its button. Leaving it alone skips it. What it asks for opens below it. */
export function Row({ name, about, action, onAction, busy, done, error, children }: {
  name: ReactNode; about: ReactNode; action?: string; onAction?: () => void; busy?: boolean; /** what it is set to by now */ done?: string; error?: string; children?: ReactNode
}) {
  return (
    <li>
      <div className="tool">
        <div><strong>{name}</strong><span className="quiet">{about}</span></div>
        {done && <span className="ob-done" role="status"><Check size={18} aria-hidden /><span>{done}</span></span>}
        {action && (!done || action.startsWith('Add')) && <Button disabled={busy} onClick={onAction}>{action}</Button>}
      </div>
      {error && <p role="alert" className="is-error">{error}</p>}
      {children && <div className="ob-open">{children}</div>}
    </li>
  )
}
