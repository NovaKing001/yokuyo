// Starts a finished "Yokuyo Dev" several times: is it new, does it keep its data, does it start over, is the normal app's data left alone?
//   node scripts/check-dev.mjs <program> <folder for pictures>
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const [program, shots = 'check'] = process.argv.slice(2)
mkdirSync(shots, { recursive: true })
const config = mkdtempSync(join(tmpdir(), 'yokuyo-dev-'))
const root = join(config, 'Yokuyo Dev')
// Windows gives every program the same folder whatever APPDATA says, so there it is named on the command line
const env = { ...process.env, XDG_CONFIG_HOME: config }
const args = process.platform === 'linux' ? ['--no-sandbox'] : [`--user-data-dir=${root}`]
// what the normal app would have there
const normal = join(config, 'Yokuyo')
mkdirSync(normal)
writeFileSync(join(normal, 'settings.json'), '{"onboarded":true,"theme":"sakura"}')

const need = (ok, what) => { if (!ok) throw new Error(what) }
async function start() {
  const app = await _electron.launch({ executablePath: program, env, timeout: 60_000, args })
  const page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  const data = await app.evaluate(({ app }) => app.getPath('userData'))
  return { app, page, data }
}
const welcome = (page) => page.getByText('What do you want to do').first().waitFor()

let { app, page, data } = await start()
await welcome(page)
need(data.startsWith(root), `its data is in ${data}`)
console.log('ok  new user, data in', data)
console.log('   ', await app.evaluate(({ BrowserWindow, Menu }) => { const w = BrowserWindow.getAllWindows()[0]; return JSON.stringify({ title: w.getTitle(), size: w.getSize(), inside: w.getContentSize(), bar: w.isMenuBarVisible(), menu: Menu.getApplicationMenu().items.map((i) => i.label) }) }))
await page.screenshot({ path: join(shots, 'dev-welcome.png') })
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('copy-picture').click())
await new Promise((r) => setTimeout(r, 1500))
need(await app.evaluate(({ clipboard }) => clipboard.has('image/png')), 'no picture was copied')
console.log('ok  picture copied')
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('smallest').click())
await new Promise((r) => setTimeout(r, 800))
await page.screenshot({ path: join(shots, 'dev-smallest.png') })
await page.evaluate(() => window.yokuyo.settings.set({ onboarded: true }))
await app.close()

const first = data
;({ app, page, data } = await start())
need(data === first && (await page.evaluate(() => window.yokuyo.settings.get())).onboarded, 'it forgot what was done')
console.log('ok  keeps its data between starts')
// Cancel changes nothing
await app.evaluate(({ Menu, dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); Menu.getApplicationMenu().getMenuItemById('start-over').click() })
await new Promise((r) => setTimeout(r, 500))
need(!app.windows()[0].isClosed(), 'Cancel closed it')
const closed = app.waitForEvent('close')
// the next start is made here and not by the app, so that this script can look at it
await app.evaluate(({ Menu, app, dialog }) => { app.relaunch = () => undefined; dialog.showMessageBox = async () => ({ response: 1 }); Menu.getApplicationMenu().getMenuItemById('start-over').click() }).catch(() => undefined)
await closed

;({ app, page, data } = await start())
await welcome(page)
need(data !== first, 'the same folder again')
const left = readdirSync(root).filter((f) => f.startsWith('user-'))
need(left.length === 1, `left behind: ${left}`)
console.log('ok  starts over as a new user, and the old data is gone')
await app.close()
need(readFileSync(join(normal, 'settings.json'), 'utf8').includes('sakura') && readdirSync(normal).length === 1, "the normal app's data changed")
console.log("ok  the normal app's data is untouched")
rmSync(config, { recursive: true, force: true })
