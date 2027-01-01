// Starts a finished Yokuyo and uses what depends on the system: its programs, downloads, files, recording.
//   node scripts/check-app.mjs <program> <folder for pictures>
// Everything goes into a folder of its own; it never touches the library of whoever runs it.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const [program, shots = 'check'] = process.argv.slice(2)
mkdirSync(shots, { recursive: true })
// a name as people have them: programs that can't deal with it would fail here
const home = mkdtempSync(join(tmpdir(), 'Zoë 雨 '))
const data = join(home, 'data')
const fixtures = resolve(import.meta.dirname, '../tests/fixtures')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
let page

async function start() {
  const app = await _electron.launch({
    executablePath: program, timeout: 120_000,
    args: [`--user-data-dir=${data}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(fixtures, 'take_ame_candy.wav')}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : ['--disable-features=AudioServiceSandbox']) /* so that the pretended microphone can read its file */],
  })
  app.process().stderr.on('data', (d) => { const t = String(d); if (!/GPU|gpu|gl_|dbus|alsa|ALSA|XPC|Debugger/.test(t)) process.stdout.write(`  [app] ${t}`) })
  page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => { bad++; console.log('ERR page', e.message) })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  return app
}
async function step(name, job) {
  const from = Date.now()
  try {
    const said = await job()
    console.log(`ok  ${name}${said === undefined ? '' : `: ${typeof said === 'string' ? said : JSON.stringify(said)}`} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
  } catch (e) {
    bad++
    console.log(`ERR ${name}: ${e.message}\n  on the page: ${await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 700)).catch(() => '?')}`)
  }
  await page.screenshot({ path: join(shots, `${name.replace(/\W+/g, '-')}.jpg`), type: 'jpeg', quality: 60 }).catch(() => undefined)
}
const need = (ok, what) => { if (!ok) throw new Error(typeof what === 'string' ? what : JSON.stringify(what)) }
const job = async (id) => {
  for (let i = 0; i < 1200; i++) {
    const j = (await page.evaluate(() => window.yokuyo.jobs.list())).find((x) => x.id === id)
    if (j?.stage === 'done') return j
    need(j && !['failed', 'cancelled', 'error'].includes(j.stage) && !j.error, j ?? 'the job is gone')
    await sleep(500)
  }
  throw new Error('took too long')
}

let app = await start()
await step('welcome', async () => { await page.getByText('What do you want to do').first().waitFor(); return page.evaluate(() => window.yokuyo.about()) })
await step('ffmpeg', async () => { const { ffmpeg } = await page.evaluate(() => window.yokuyo.tools.status()); need(ffmpeg.ok && ffmpeg.source === 'bundled', ffmpeg); return ffmpeg.version })
await step('starter lesson', async () => { const l = await page.evaluate(() => window.yokuyo.library.list()); need(l.length === 1, l); return l[0].title })
await step('own file', async () => {
  const path = join(home, '今日の会話.wav')
  copyFileSync(join(fixtures, 'ame_ref.wav'), path)
  const [j] = await page.evaluate((p) => window.yokuyo.library.importLocal([p]), path)
  const done = await job(j.id)
  need(done.mediaId, done)
  const sound = await page.evaluate(async (id) => { const r = await fetch((await window.yokuyo.library.get(id)).mediaUrl); return (await r.arrayBuffer()).byteLength }, done.mediaId)
  need(sound === readFileSync(path).length, `${sound} bytes`)
})
await step('yt-dlp', async () => { const { ytdlp } = await page.evaluate(() => window.yokuyo.tools.installYtdlp()); need(ytdlp.ok, ytdlp); return ytdlp.version })
await step('voice', async () => {
  const s = await page.evaluate(() => window.yokuyo.voice.status())
  need(s.ok, s)
  need((await page.evaluate(() => window.yokuyo.voice.install())).installed, 'not installed')
  const r = await page.evaluate(async () => { const x = await window.yokuyo.voice.sentence('今日はいい天気ですね。', 10005); return { bytes: x.wav.byteLength, text: x.cue.text } })
  need(r.bytes > 50_000, r)
  return r
})
await step('Whisper', async () => {
  const s = await page.evaluate(() => window.yokuyo.whisper.status())
  need(s.ok, s)
  console.log('  graphics card:', JSON.stringify(s.gpu))
  await page.evaluate(() => window.yokuyo.whisper.install('small'))
  const id = (await page.evaluate(() => window.yokuyo.library.list())).find((i) => i.source.type === 'sample').id
  const j = await page.evaluate((i) => window.yokuyo.whisper.transcribe(i, 'subtitles'), id)
  await job(j.id)
  const lines = await page.evaluate(async (i) => { const m = await window.yokuyo.library.get(i); const t = m.subtitles.find((x) => x.origin === 'whisper'); return (await window.yokuyo.subtitles.cues(i, t.id)).map((c) => c.text) }, id)
  need(lines.join('').includes('天気'), lines)
  return `${lines.length} lines, ${lines.slice(0, 3).join(' ')}; then ${JSON.stringify((await page.evaluate(() => window.yokuyo.whisper.status())).gpu)}`
})
await app.close()

// a second start finds everything again
app = await start()
await step('second start', async () => { const l = await page.evaluate(async () => { await window.yokuyo.settings.set({ onboarded: true }); return window.yokuyo.library.list() }); need(l.length === 2, l); await page.reload(); await page.locator('.top-nav').waitFor(); await sleep(1500) })
await step('practice', async () => {
  await page.getByText('First lines').first().click()
  await page.locator('.main-btn').waitFor()
  await sleep(4000)
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await sleep(1500)
  const button = () => page.locator('.main-btn').innerText()
  const till = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.main-btn')?.innerText ?? ''), re, { polling: 50 })
  await page.keyboard.press('r')
  await till('Skip|Start now|Stop')
  if (/Skip/.test(await button())) await page.keyboard.press('r')
  await till('Stop')
  await page.locator('.result').waitFor({ timeout: 40_000 })
  await sleep(1500)
  const said = (await page.locator('.result').innerText()).replace(/\s*\n+\s*/g, ' | ').slice(0, 160)
  need(/^\d+ /.test(said), said)
  return said
})
await step('settings over the page', async () => { await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,'); await page.getByRole('heading', { name: 'Settings' }).first().waitFor(); await sleep(500) })
await app.close()
console.log(bad ? `${bad} problems` : 'All is well')
process.exit(bad ? 1 : 0)
