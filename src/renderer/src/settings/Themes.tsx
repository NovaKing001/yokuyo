import { THEMES } from '@shared/themes'
import type { ThemeChoice, ThemeId } from '@shared/themes'
import { useApp } from '@/store/app'

/** A small stage in the theme's own colors: the original, your voice over it, and a match. */
function Preview({ theme }: { theme: ThemeId }) {
  return (
    <span className="theme-preview" data-theme={theme} aria-hidden>
      <svg viewBox="0 0 120 52" preserveAspectRatio="xMidYMid slice">
        <path className="tp-hair" d="M0 14H120M0 26H120M0 38H120" />
        <path className="tp-original" d="M14 36C26 34 30 15 46 15S72 24 84 32" />
        <path className="tp-voice" d="M14 33C27 33 32 18 46 17S70 21 84 34" />
        <circle className="tp-gold" cx="102" cy="20" r="5" />
      </svg>
    </span>
  )
}

/** `value` and `onChange`: for a choice other than the theme of the app. `only`: just these, without groups. */
export function ThemePicker({ value, onChange, only }: { value?: ThemeChoice; only?: readonly ThemeChoice[]; onChange?: (id: ThemeChoice) => void } = {}) {
  const { settings: s, set } = useApp()
  const now = value ?? s.theme
  const choose = onChange ?? ((theme: ThemeChoice) => void set({ theme }))
  const card = (id: ThemeChoice, name: string, full = name) => (
    <label key={id} className="theme-card">
      <input type="radio" name="theme" aria-label={full} checked={now === id} onChange={() => choose(id)} />
      {id === 'system' ? <span className="theme-both"><Preview theme="dark" /><Preview theme="light" /></span> : <Preview theme={id} />}
      <span>{name}</span>
    </label>
  )
  if (only) {
    return (
      <div className="theme-cards" role="radiogroup" aria-label="Theme">
        {only.map((id) => { const t = THEMES.find((x) => x.id === id); return card(id, t?.name ?? 'Same as system', t?.group === 'Catppuccin' ? `Catppuccin ${t.name}` : undefined) })}
      </div>
    )
  }
  return (
    <div className="themes" role="radiogroup" aria-label="Theme">
      <span className="field-label">Theme</span>
      {(['Yokuyo', 'Catppuccin', 'More dark', 'More light'] as const).map((group) => (
        <div key={group}>
          <small>{group}</small>
          <div className="theme-cards">
            {group === 'Yokuyo' && card('system', 'Same as system')}
            {THEMES.filter((t) => t.group === group).map((t) => card(t.id, t.name, group === 'Catppuccin' ? `Catppuccin ${t.name}` : t.name))}
          </div>
        </div>
      ))}
    </div>
  )
}
