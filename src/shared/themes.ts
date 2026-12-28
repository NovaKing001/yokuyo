/** The themes to choose from. Their colors are in the renderer's styles/tokens.css and styles/themes.css. */
export const THEMES = [
  { id: 'dark', name: 'Dark', group: 'Yokuyo', light: false, ground: '#16302f' },
  { id: 'light', name: 'Light', group: 'Yokuyo', light: true, ground: '#eef3ee' },
  { id: 'sumi', name: 'Sumi', group: 'Yokuyo', light: false, ground: '#000000' },
  { id: 'sakura', name: 'Sakura', group: 'Yokuyo', light: true, ground: '#fdf1f4' },
  { id: 'latte', name: 'Latte', group: 'Catppuccin', light: true, ground: '#eff1f5' },
  { id: 'frappe', name: 'Frappé', group: 'Catppuccin', light: false, ground: '#303446' },
  { id: 'macchiato', name: 'Macchiato', group: 'Catppuccin', light: false, ground: '#24273a' },
  { id: 'mocha', name: 'Mocha', group: 'Catppuccin', light: false, ground: '#1e1e2e' },
  { id: 'kanagawa', name: 'Kanagawa', group: 'More dark', light: false, ground: '#1f1f28' },
  { id: 'tokyo-night', name: 'Tokyo Night', group: 'More dark', light: false, ground: '#1a1b26' },
  { id: 'rose-pine', name: 'Rosé Pine', group: 'More dark', light: false, ground: '#191724' },
  { id: 'gruvbox', name: 'Gruvbox', group: 'More dark', light: false, ground: '#282828' },
  { id: 'everforest', name: 'Everforest', group: 'More dark', light: false, ground: '#2d353b' },
  { id: 'nord', name: 'Nord', group: 'More dark', light: false, ground: '#2e3440' },
  { id: 'dracula', name: 'Dracula', group: 'More dark', light: false, ground: '#282a36' },
  { id: 'one-dark', name: 'One Dark', group: 'More dark', light: false, ground: '#282c34' },
  { id: 'solarized', name: 'Solarized', group: 'More dark', light: false, ground: '#002b36' },
  { id: 'kanagawa-lotus', name: 'Kanagawa Lotus', group: 'More light', light: true, ground: '#f2ecbc' },
  { id: 'rose-pine-dawn', name: 'Rosé Pine Dawn', group: 'More light', light: true, ground: '#faf4ed' },
  { id: 'gruvbox-light', name: 'Gruvbox Light', group: 'More light', light: true, ground: '#fbf1c7' },
  { id: 'solarized-light', name: 'Solarized Light', group: 'More light', light: true, ground: '#fdf6e3' },
] as const

export type ThemeId = (typeof THEMES)[number]['id']
export type ThemeChoice = 'system' | ThemeId

export const isThemeChoice = (v: unknown): v is ThemeChoice => v === 'system' || THEMES.some((t) => t.id === v)
/** The theme to show: "system" is Yokuyo's own dark or light. */
export const themeFor = (choice: unknown, systemLight: boolean) =>
  THEMES.find((t) => t.id === choice) ?? (choice === 'system' && systemLight ? THEMES[1] : THEMES[0])
