import '@fontsource/zen-maru-gothic/400.css'
import '@fontsource/zen-maru-gothic/500.css'
import '@fontsource/zen-maru-gothic/700.css'
import '@fontsource/zen-maru-gothic/900.css'
// For books. A file of it is only read once letters of it are shown.
import '@fontsource/zen-old-mincho/400.css'
import '@fontsource/zen-old-mincho/700.css'
import './styles/tokens.css'
import './styles/themes.css'
import './styles/base.css'
import './styles/library.css'
import './styles/studio.css'
import './styles/karaoke.css'
import './styles/pages.css'
import './styles/lessons.css'
import './styles/review.css'
import './styles/cold.css'
import './styles/playlist.css'
import './styles/speakers.css'
import './styles/dictionary.css'
import './styles/sounds.css'
import './styles/shadow.css'
import './styles/asbplayer.css'
import './styles/watch.css'
import './styles/jimaku.css'
import './styles/pictures.css'
import './styles/known.css'
import './styles/anki.css'
import './styles/learn.css'
import './styles/sentences.css'
import './styles/help.css'
import './styles/books.css'
import './styles/reader.css'
import { createRoot } from 'react-dom/client'
import { loadEngine } from './lib/engine'
import { applyCustomCss, applyLastTheme, applyTheme, loadCustomCss } from './lib/theme'

async function boot() {
  applyLastTheme()
  if (!window.yokuyo) {
    if (!import.meta.env.DEV) throw new Error('Yokuyo has to run inside its desktop window.')
    window.yokuyo = (await import('./dev/mock')).createMockApi()
  }
  await loadEngine()
  const [{ App }, { useApp }] = await Promise.all([import('./App'), import('./store/app')])
  await useApp.getState().start()
  applyTheme(useApp.getState().settings.theme)
  applyCustomCss(loadCustomCss())
  createRoot(document.getElementById('root')!).render(<App />)
}

boot().catch((e: unknown) => {
  const root = document.getElementById('root')!
  const box = document.createElement('main')
  box.className = 'crash'
  const h = document.createElement('h1')
  h.textContent = 'Yokuyo could not start'
  const p = document.createElement('p')
  p.textContent = e instanceof Error ? e.message : String(e)
  box.append(h, p)
  root.replaceChildren(box)
})
