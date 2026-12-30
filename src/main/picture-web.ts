import { Menu, WebContentsView, session, type BrowserWindow, type Rectangle } from 'electron'
import { PICTURE_SITES, isPictureSite } from '@shared/pictures'
import type { PictureSite, PictureWebEvent } from '@shared/types'
import { plainMessage } from './errors'
import { fetchPicture } from './picture-search'

/** A picture search of its own site, laid over a dialog of the page. It is a web page like in a browser: it has no access to Yokuyo, and is gone when it is closed. */
export class PictureWeb {
  private view?: WebContentsView
  private word = ''
  constructor(private readonly win: () => BrowserWindow | undefined, private readonly tell: (e: PictureWebEvent) => void) {}

  private session() {
    const s = session.fromPartition('persist:pictures')
    s.setPermissionRequestHandler((_wc, _p, allow) => allow(false))
    s.setPermissionCheckHandler(() => false)
    s.setSpellCheckerEnabled(false)
    s.removeAllListeners('will-download')
    s.on('will-download', (e) => e.preventDefault())
    return s
  }

  async open(o: { site: PictureSite; text: string; word: string; at: Rectangle }): Promise<void> {
    const win = this.win()
    if (!win || !isPictureSite(o.site)) return
    this.close()
    this.word = String(o.word).slice(0, 40)
    const s = this.session()
    const view = new WebContentsView({ webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false } })
    this.view = view
    const wc = view.webContents
    const web = (url: string): boolean => /^https?:\/\//i.test(url)
    wc.setWindowOpenHandler(({ url }) => { if (web(url)) void wc.loadURL(url).catch(() => undefined); return { action: 'deny' } })
    const stay = (e: { preventDefault(): void; url: string }): void => { if (!web(e.url)) e.preventDefault() }
    // Every page of Yokuyo is kept from leaving, see lockNavigation. This one has to move: Google opens an empty page first and goes on from there.
    wc.removeAllListeners('will-navigate')
    wc.removeAllListeners('will-redirect')
    wc.on('will-navigate', stay)
    wc.on('will-redirect', stay)
    const state = (): void => { if (this.view === view) this.tell({ type: 'state', loading: wc.isLoadingMainFrame(), back: wc.navigationHistory.canGoBack() }) }
    for (const e of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page'] as const) wc.on(e as 'did-stop-loading', state)
    wc.on('did-fail-load', (_e, code, _d, _url, main) => { if (main && code !== -3) this.tell({ type: 'error', message: 'The page could not be opened. Check your internet connection.' }) })
    wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); this.tell({ type: 'close' }) } })
    wc.on('context-menu', (_e, p) => {
      const picture = p.mediaType === 'image' && p.srcURL
      Menu.buildFromTemplate(picture ? [
        { label: `Use for ${this.word}`, click: () => void this.take(p.srcURL) },
        { label: 'Copy the picture', click: () => wc.copyImageAt(p.x, p.y) },
      ] : [{ label: 'Right-click a picture to use it', enabled: false }]).popup({ window: win })
    })
    win.contentView.addChildView(view)
    this.place(o.at)
    wc.focus()
    await this.go(o.site, o.text)
  }
  /** In the measures of the page, which can be zoomed. */
  place(at: Rectangle): void {
    const win = this.win()
    if (!this.view || !win || ![at?.x, at?.y, at?.width, at?.height].every(Number.isFinite)) return
    const z = win.webContents.getZoomFactor()
    this.view.setBounds({ x: Math.round(at.x * z), y: Math.round(at.y * z), width: Math.round(at.width * z), height: Math.round(at.height * z) })
  }
  async go(site: PictureSite, text: string): Promise<void> {
    if (this.view && isPictureSite(site)) await this.view.webContents.loadURL(PICTURE_SITES[site].url(String(text).slice(0, 200))).catch(() => undefined) // did-fail-load says it
  }
  back(): void { this.view?.webContents.navigationHistory.goBack() }
  private async take(url: string): Promise<void> {
    const page = this.view?.webContents.getURL()
    this.tell({ type: 'taking' })
    try {
      const { bytes, type } = await fetchPicture((u, init) => this.session().fetch(u, init), url)
      this.tell({ type: 'picked', bytes, mime: type, url: page ?? '' })
    } catch (e) { this.tell({ type: 'error', message: plainMessage(e) }) }
  }
  close(): void {
    const { view } = this
    this.view = undefined
    if (!view) return
    const win = this.win()
    if (win && !win.isDestroyed()) { win.contentView.removeChildView(view); win.webContents.focus() }
    view.webContents.close()
  }
}
