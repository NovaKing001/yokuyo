import type { CSSProperties } from 'react'
import { fontCss } from '@shared/popup'
import { useApp } from '@/store/app'

/** How the user wants the pop-up to look: attributes and variables that styles/watch.css reads. */
export function usePopupLook() {
  const s = useApp((x) => x.settings)
  return {
    'data-layout': s.popupLayout,
    'data-compact': s.popupCompact || undefined,
    'data-stick': s.popupStick || undefined,
    'data-glass': s.popupSolid < 1 || undefined,
    'data-hide': s.popupHide.join(' ') || undefined,
    style: { '--pop-text': s.popupText, '--pop-width': `${s.popupWidth}rem`, '--pop-solid': `${s.popupSolid * 100}%`, '--pop-font': fontCss(s.popupFont) } as CSSProperties,
  }
}
