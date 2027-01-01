// The build for trying Yokuyo as a new user does (electron-builder.dev.mjs). Its data is a folder of its own that starts
// empty with every build and whenever it is asked to. The page stays exactly as everybody sees it: all there is for
// testing stands in the window's menu bar.
import { BrowserWindow, ClipboardItem, app, clipboard, dialog, shell, type MenuItemConstructorOptions } from 'electron'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface DevBuild { id: string; commit?: string }
interface Current { build: string; folder: string }

const FOLDER = /^user-[0-9a-z]+$/
const FILE = 'current.json'

const readCurrent = (root: string): Current | undefined => {
  try {
    const c = JSON.parse(readFileSync(join(root, FILE), 'utf8')) as Current
    return typeof c.build === 'string' && FOLDER.test(c.folder) ? c : undefined
  } catch {
    return undefined
  }
}

/** From here on a new, empty folder counts. The old one goes at the next start, when nothing has it open any more. */
export function startOver(root: string, build: string, now = Date.now()): string {
  const before = readCurrent(root)?.folder
  let folder = `user-${now.toString(36)}`
  while (folder === before) folder = `user-${(++now).toString(36)}`
  mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, FILE), JSON.stringify({ build, folder } satisfies Current))
  return folder
}

/** The folder for this start: the one from last time if it was this build, and otherwise a new one. */
export function devFolder(root: string, build: string): string {
  const now = readCurrent(root)
  return join(root, now?.build === build ? now.folder : startOver(root, build))
}

/** Removes the folders of earlier new users. Only folders this file has named are touched. */
export function clearOld(root: string): void {
  const keep = readCurrent(root)?.folder
  if (!keep) return
  for (const f of readdirSync(root, { withFileTypes: true })) {
    if (!f.isDirectory() || !FOLDER.test(f.name) || f.name === keep) continue
    try { rmSync(join(root, f.name), { recursive: true, force: true }) } catch { /* still open somewhere: the next start tries again */ }
  }
}

function readBuild(): DevBuild | undefined {
  if (!app.isPackaged) return undefined
  try {
    const { devBuild } = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { devBuild?: DevBuild }
    return typeof devBuild?.id === 'string' ? devBuild : undefined
  } catch {
    return undefined
  }
}

let root = ''
/** Set only in "Yokuyo Dev". */
export let devBuild: DevBuild | undefined

/** Before anything asks for the data folder, and before the page has one. Changes nothing in the normal app. */
export function useDevFolder(): void {
  const build = readBuild()
  if (!build) return
  devBuild = build
  root = app.getPath('userData')
  const folder = devFolder(root, build.id)
  app.setPath('userData', folder)
  app.setPath('sessionData', folder)
}
/** Once this is the only Yokuyo Dev that runs. */
export const clearOldDevFolders = (): void => { if (devBuild) clearOld(root) }

export const devTitle = (b: DevBuild): string => `Yokuyo Dev ${app.getVersion()}${b.commit ? ` (${b.commit})` : ''}`

async function askToStartOver(build: DevBuild): Promise<void> {
  const { response } = await dialog.showMessageBox(BrowserWindow.getAllWindows()[0], {
    type: 'question', buttons: ['Cancel', 'Start over'], defaultId: 1, cancelId: 0, title: devTitle(build),
    message: 'Start over as a new user?',
    detail: 'Everything you did in Yokuyo Dev is deleted, and it opens again as on the first day. Your normal Yokuyo is not touched. Cards already in Anki stay there.',
  })
  if (response !== 1) return
  startOver(root, build.id)
  app.relaunch({ ...(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : {}), args: process.argv.slice(1).filter((a) => a.startsWith('--')) })
  app.quit()
}

async function copyPicture(win?: BrowserWindow): Promise<void> {
  const picture = await win?.webContents.capturePage()
  if (picture) await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(picture.toPNG())], { type: 'image/png' }) })])
}

export function devMenu(build: DevBuild): MenuItemConstructorOptions {
  const win = (): BrowserWindow | undefined => BrowserWindow.getAllWindows()[0]
  const size = (width: number, height: number) => (): void => { const w = win(); if (!w) return; w.setFullScreen(false); w.unmaximize(); w.setSize(width, height); w.center() }
  return {
    label: 'Testing', submenu: [
      { id: 'start-over', label: 'Start over as a new user…', click: () => void askToStartOver(build) },
      { type: 'separator' },
      { id: 'copy-picture', label: 'Copy a picture of this window', click: () => void copyPicture(win()).catch((e) => console.error('The picture could not be copied', e)) },
      { label: 'Window size', submenu: [
        { label: 'As on the first start', click: size(1280, 840) },
        { id: 'smallest', label: 'Smallest', click: size(1024, 680) },
      ] },
      { label: 'Show the test data', click: () => void shell.openPath(app.getPath('userData')) },
    ],
  }
}
