import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'
import type { ShortcutId } from '@shared/shortcuts'
import { shortcutName } from '@/lib/shortcuts'

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'voice' | 'soft' | 'plain'; tip?: string; shortcut?: ShortcutId }
export function Button({ variant = 'soft', tip, shortcut, className = '', ...rest }: BtnProps) {
  return <button type="button" className={`btn btn-${variant} ${className}`} data-tip={tip} data-shortcut={shortcut} {...rest} />
}

/** Icon-only button: the label is read aloud and shown as a tooltip together with its key. */
export function IconButton({ label, keys, shortcut, className = '', pressed, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; /** a key that can't be changed */ keys?: string; shortcut?: ShortcutId; pressed?: boolean }) {
  return <button type="button" className={`icon-btn ${className}`} aria-label={label} data-tip={label} data-keys={keys} data-shortcut={shortcut} aria-pressed={pressed} {...rest} />
}

export function Segmented<T extends string>({ value, options, onChange, label, disabled }: {
  value: T; options: { value: T; label: string; tip?: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean
}) {
  const name = useId()
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? 'is-on' : ''} data-tip={o.tip}>
          <input type="radio" name={name} checked={o.value === value} disabled={disabled} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden />
      <span className="switch-text">{label}{hint && <small>{hint}</small>}</span>
    </label>
  )
}

export function Select({ label, value, options, onChange, disabled, hideLabel }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean; hideLabel?: boolean
}) {
  return (
    <label className={`select ${hideLabel ? 'select-bare' : ''}`}>
      <span className={hideLabel ? 'sr-only' : 'field-label'}>{label}</span>
      <span className="select-box">
        <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden />
      </span>
    </label>
  )
}

export function Slider({ label, value, min, max, step, onChange, onCommit, format, hideLabel }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; onCommit?: (v: number) => void; format?: (v: number) => string; hideLabel?: boolean
}) {
  const id = useId() // the readout is labelable too, so the label has to name the slider itself
  const fill = ((value - min) / (max - min)) * 100
  return (
    <label className="slider" htmlFor={id}>
      <span className={hideLabel ? 'sr-only' : 'field-label'}>{label}{format && <output>{format(value)}</output>}</span>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value} style={{ '--fill': `${fill}%` } as React.CSSProperties}
        aria-valuetext={format?.(value)} onChange={(e) => onChange(+e.target.value)}
        onPointerUp={(e) => onCommit?.(+e.currentTarget.value)} onKeyUp={(e) => onCommit?.(+e.currentTarget.value)}
      />
    </label>
  )
}

// Everything outside of an open dialog is inert and behind it, so what has to be seen and used from anywhere goes into it.
let open: HTMLDialogElement[] = []
const watchers = new Set<() => void>()
const setOpenDialogs = (next: HTMLDialogElement[]) => { open = next; watchers.forEach((f) => f()) }
/** The dialog in front; null when there is none. */
export const useTopDialog = () => useSyncExternalStore((f) => { watchers.add(f); return () => void watchers.delete(f) }, () => open.at(-1) ?? null)

/** Native <dialog>: focus trap, Esc and inert background come for free. */
export function Dialog({ title, onClose, children, className = '', footer }: { title: string; onClose: () => void; children: ReactNode; className?: string; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) {
      d.showModal()
      ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus({ preventScroll: true })
    }
    setOpenDialogs([...open, d])
    return () => setOpenDialogs(open.filter((x) => x !== d))
  }, [])
  return (
    <dialog
      ref={ref} tabIndex={-1} className={`dialog ${className}`} aria-labelledby={heading}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="dialog-inner">
        <header><h2 id={heading}>{title}</h2><IconButton label="Close" keys="Esc" onClick={onClose}><X size={20} /></IconButton></header>
        <div className="dialog-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  )
}

/** A button that opens a small panel next to it. */
export function Popover({ button, label, children, align = 'start', className = '', shortcut, letGo }: {
  button: ReactNode; label: string; children: (close: () => void) => ReactNode; align?: 'start' | 'end'; className?: string; shortcut?: ShortcutId
  /** Once it is closed, the keys belong to the page again and not to its button, which Space would press */ letGo?: boolean
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
  useLayoutEffect(() => {
    if (!open || !anchor.current || !panel.current) return
    const place = () => {
      const a = anchor.current!.getBoundingClientRect()
      const p = panel.current!
      const h = p.scrollHeight + 2
      const below = innerHeight - a.bottom - 16
      const above = a.top - 16
      const up = h > below && above > below
      const maxHeight = Math.max(160, up ? above : below)
      const left = align === 'end' ? a.right - p.offsetWidth : a.left
      setPos({ left: Math.max(8, Math.min(left, innerWidth - p.offsetWidth - 8)), top: up ? Math.max(8, a.top - Math.min(h, maxHeight) - 6) : a.bottom + 6, maxHeight })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(panel.current)
    addEventListener('resize', place)
    const away = (e: PointerEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault() // or a dialog around it would close too
      setOpen(false)
      if (!letGo) anchor.current?.focus()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc, true)
    return () => { ro.disconnect(); removeEventListener('resize', place); removeEventListener('pointerdown', away); removeEventListener('keydown', esc, true) }
  }, [open, align, letGo])
  const placed = !!pos
  useEffect(() => { if (open && placed) panel.current?.focus({ preventScroll: true }) }, [open, placed])
  const close = () => { setOpen(false); if (!letGo) anchor.current?.focus() }
  return (
    <>
      <button ref={anchor} type="button" className={`popover-btn ${className}`} aria-expanded={open} aria-label={label} data-tip={open ? undefined : label} data-shortcut={shortcut} onClick={() => { setPos(null); setOpen(!open) }}>{button}</button>
      {open && (
        <div ref={panel} className="popover" role="dialog" aria-label={label} tabIndex={-1} style={pos ? { ...pos } : { visibility: 'hidden' }}>
          {children(close)}
        </div>
      )}
    </>
  )
}

/** One tooltip for the whole window, driven by data-tip and data-shortcut (or data-keys). */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; keys?: string; x: number; y: number; below: boolean } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [dx, setDx] = useState(0)
  useEffect(() => {
    let timer = 0
    let target: Element | null = null
    const show = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') ?? null
      if (el === target) return
      clearTimeout(timer)
      setTip(null)
      target = el
      if (!el || (e.type === 'focusin' && !el.matches(':focus-visible'))) return
      timer = window.setTimeout(() => {
        const text = el.getAttribute('data-tip')
        if (!text || !el.isConnected) return
        const r = el.getBoundingClientRect()
        const below = r.top < 56
        const shortcut = el.getAttribute('data-shortcut') as ShortcutId | null
        setTip({ text, keys: (shortcut ? shortcutName(shortcut) : el.getAttribute('data-keys')) || undefined, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below })
      }, e.type === 'focusin' ? 0 : 350)
    }
    const hide = () => { clearTimeout(timer); target = null; setTip(null) }
    addEventListener('pointerover', show)
    addEventListener('focusin', show)
    addEventListener('focusout', hide)
    addEventListener('pointerdown', hide)
    addEventListener('keydown', hide)
    return () => {
      removeEventListener('pointerover', show); removeEventListener('focusin', show); removeEventListener('focusout', hide)
      removeEventListener('pointerdown', hide); removeEventListener('keydown', hide)
    }
  }, [])
  useLayoutEffect(() => {
    if (!tip || !ref.current) return
    // The top layer keeps it in front of the pop-up dictionary and of dialogs, which are there as well.
    if (!ref.current.matches(':popover-open')) ref.current.showPopover()
    const half = ref.current.offsetWidth / 2
    setDx(Math.max(8 - (tip.x - half), Math.min(0, innerWidth - 8 - (tip.x + half))))
  }, [tip])
  if (!tip) return null
  return (
    <div ref={ref} popover="manual" className="tooltip" role="tooltip" style={{ left: tip.x + dx, top: tip.y, transform: `translate(-50%, ${tip.below ? '0' : '-100%'})` }}>
      {tip.text}{tip.keys && <kbd>{tip.keys}</kbd>}
    </div>
  )
}

export function Progress({ value, label }: { value?: number; label: string }) {
  return (
    <div className={`progress ${value === undefined ? 'is-unknown' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}>
      <span style={value === undefined ? undefined : { width: `${value * 100}%` }} />
    </div>
  )
}
