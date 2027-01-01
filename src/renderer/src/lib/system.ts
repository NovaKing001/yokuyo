/** Asked each time, because the page's bridge isn't there yet when this file is read. */
export const isMac = (): boolean => globalThis.window?.yokuyo?.platform === 'darwin'

/** How the main modifier key is called where it is written out, as in Ctrl+V. */
export const mainKey = (): string => (isMac() ? '⌘' : 'Ctrl+')
