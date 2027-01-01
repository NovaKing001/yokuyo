import { BrowserWindow, Menu, app, nativeTheme, screen, session, shell, systemPreferences, type MenuItemConstructorOptions, type Rectangle, type WebContents } from 'electron'
import { join } from 'node:path'
import { themeFor } from '@shared/themes'
import type { ThemeChoice } from '@shared/themes'
import { devBuild, devMenu, devTitle } from './dev-build'
import { APP_URL } from './protocols'
import { UserError } from './errors'
import { readJson, writeJson } from './store'

export const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const ORIGIN = new URL(DEV_URL ?? APP_URL)

/** Is this one of our own pages? Compares scheme and host, since "origin" is null for custom schemes in Node. */
export function isOurs(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === ORIGIN.protocol && u.host === ORIGIN.host
  } catch {
    return false
  }
}

export async function openExternal(url: string): Promise<void> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new UserError("That isn't a web address.")
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new UserError('Only web links can be opened.')
  await shell.openExternal(u.href)
}

/** The microphone, the full screen, copying text and the names of the fonts, from our own page, and nothing else. */
export function lockPermissions(): void {
  const s = session.defaultSession
  s.setPermissionRequestHandler((_wc, permission, allow, details) => {
    const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
    const yes = ((permission === 'fullscreen' || (permission as string) === 'local-fonts' || permission === 'clipboard-sanitized-write') && isOurs(details.requestingUrl)) || (permission === 'media' && types.length > 0 && types.every((t) => t === 'audio') && isOurs(details.requestingUrl))
    // macOS asks the person once, and answers by itself after that
    if (yes && permission === 'media' && process.platform === 'darwin') void systemPreferences.askForMediaAccess('microphone').then(allow, () => allow(false))
    else allow(yes)
  })
  s.setPermissionCheckHandler((_wc, permission, origin, details) => ((permission === 'media' && details.mediaType === 'audio') || ['clipboard-sanitized-write', 'local-fonts'].includes(permission)) && isOurs(origin || details.requestingUrl))
}

export function lockNavigation(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    void openExternal(url).catch(() => undefined)
    return { action: 'deny' }
  })
  const stay = (e: { preventDefault(): void; url: string }): void => {
    if (!isOurs(e.url)) e.preventDefault()
  }
  contents.on('will-navigate', stay)
  contents.on('will-redirect', stay)
  contents.on('will-attach-webview', (e) => e.preventDefault())
}

function menu(): Menu {
  const mac = process.platform === 'darwin'
  const view: MenuItemConstructorOptions[] = [
    { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
    ...(app.isPackaged ? [] : [{ type: 'separator' as const }, { role: 'reload' as const }]), { role: 'toggleDevTools' },
  ]
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' as const }] : [{ label: 'File', submenu: [{ role: 'quit' as const }] }]),
    { role: 'editMenu' },
    { label: 'View', submenu: view },
    ...(mac ? [{ role: 'windowMenu' as const }] : []),
    ...(devBuild ? [devMenu(devBuild)] : []),
  ])
}

interface Saved { bounds?: Rectangle; maximized?: boolean }
const visible = (r: Rectangle): boolean =>
  screen.getAllDisplays().some(({ workArea: a }) => r.x < a.x + a.width - 100 && r.x + r.width > a.x + 100 && r.y >= a.y - 20 && r.y < a.y + a.height - 80)

export async function createWindow(stateFile: string, theme: ThemeChoice): Promise<BrowserWindow> {
  Menu.setApplicationMenu(menu())
  const saved = await readJson<Saved>(stateFile)
  const b = saved?.bounds
  const good = b && [b.x, b.y, b.width, b.height].every(Number.isFinite)
  const win = new BrowserWindow({
    width: good ? b.width : 1280,
    height: good ? b.height : 840,
    ...(good && visible(b) ? { x: b.x, y: b.y } : {}),
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: themeFor(theme, !nativeTheme.shouldUseDarkColors).ground,
    autoHideMenuBar: !devBuild,
    title: devBuild ? devTitle(devBuild) : 'Yokuyo',
    ...(process.platform === 'linux' ? { icon: join(app.getAppPath(), 'resources/icon.png') } : {}),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: false, // the pitch graph and recording go on behind other windows
    },
  })
  if (devBuild) {
    win.on('page-title-updated', (e) => e.preventDefault())
    win.on('enter-full-screen', () => win.setMenuBarVisibility(false))
    win.on('leave-full-screen', () => win.setMenuBarVisibility(true))
  }
  if (saved?.maximized) win.maximize()
  win.once('ready-to-show', () => win.show())

  let timer: NodeJS.Timeout | undefined
  const save = (): void => {
    clearTimeout(timer)
    if (!win.isDestroyed()) void writeJson(stateFile, { bounds: win.getNormalBounds(), maximized: win.isMaximized() }).catch(() => undefined)
  }
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(save, 400)
  }
  win.on('resize', later)
  win.on('move', later)
  win.on('close', save)
  return win
}
