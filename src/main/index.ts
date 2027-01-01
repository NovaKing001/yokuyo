import { spawn } from 'node:child_process'
import { BrowserWindow, app, clipboard, dialog, ipcMain, nativeImage, net, safeStorage, session, shell, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { partOn } from '@shared/parts'
import type { DownloadRequest, Job } from '@shared/types'
import { about } from './about'
import { Anki } from './anki'
import { Asbplayer } from './asbplayer'
import { BookSpeech } from './book-speech'
import { Books } from './books'
import { Collector } from './asbplayer/collect'
import { Dictionaries } from './dictionaries'
import { convertInWorker } from './dictionaries/convert'
import { UserError, plainMessage } from './errors'
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, mediaKind, scanFolder } from './files'
import { Importer } from './importer'
import { Jellyfin, type Vault } from './jellyfin'
import { Jimaku } from './jimaku'
import { Known } from './known'
import { LIST_EXTENSIONS, readListFile } from './known-list'
import { CALL, type Events, type MainApi, type Reply } from './ipc'
import { Jobs, type JobContext, type JobOutcome, type JobSpec } from './jobs'
import { Lessons } from './lessons'
import { PictureWeb } from './picture-web'
import { fetchPicture, searchPictures } from './picture-search'
import { Drawings, Recordings, WordCache } from './word-web'
import { Pictures } from './pictures'
import { Playlist } from './playlist'
import { Looped } from './looped'
import { Review } from './review'
import { WordTries } from './word-tries'
import { Library, readSubtitleFile } from './library'
import { Ffmpeg } from './media/ffmpeg'
import { ANALYSIS_FILE } from './media/prepare'
import { killAll } from './proc'
import { APP_URL, devPolicy, inlineImage, registerSchemes, serveApp, serveMedia } from './protocols'
import { SettingsStore } from './settings'
import { flushWrites, readJson, writeJson } from './store'
import { Signs } from './signs'
import { SUBTITLE_EXTENSIONS, srtName, toSrt } from './subtitles'
import { Speakers } from './speakers'
import { Takes } from './takes'
import { Tools } from './tools'
import { voiceStyle } from '@shared/voices'
import { Updates } from './updates'
import { Voice } from './voice'
import { cleanWord, wordText } from './voice/speech'
import { DEV_URL, createWindow, isOurs, lockNavigation, lockPermissions, openExternal } from './window'
import { Whisper } from './whisper'
import { linesFrom, timeWords, type Transcript } from './whisper/transcript'
import { YoutubeClient } from './youtube/client'
import { checkUrl } from './youtube/info'

registerSchemes()
if (process.platform === 'win32') app.setAppUserModelId('io.github.yokuyo') // the same as in electron-builder.yml, or the taskbar shows two
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('disable-component-update') // nothing Chromium would fetch is used here

let win: BrowserWindow | undefined

function send<E extends keyof Events>(event: E, payload: Events[E]): void {
  if (win && !win.isDestroyed()) win.webContents.send(event, payload)
}
/** Many changes in a row reach the page as one, the last. */
function throttled(ms: number, fn: () => void): () => void {
  let timer: NodeJS.Timeout | undefined
  let last = 0
  return () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      last = Date.now()
      fn()
    }, Math.max(0, last + ms - Date.now()))
  }
}

async function start(): Promise<void> {
  session.defaultSession.setSpellCheckerEnabled(false) // first of all, or Chromium downloads dictionaries
  const data = app.getPath('userData')
  const at = (...p: string[]): string => join(data, ...p)
  await mkdir(data, { recursive: true })

  const settings = new SettingsStore(at('settings.json'))
  await settings.load()
  const takes = new Takes(at('takes'), () => {
    send('takes:change', undefined)
    libraryChanged()
  })
  const library = new Library(at('library.json'), at('library'), () => settings.get().libraryDir, (id) => takes.stats(id), () => libraryChanged())
  const libraryChanged = throttled(80, () => send('library:change', library.list()))
  await takes.load()
  await library.load()

  const tools = new Tools(at('bin'), () => settings.get(), (url, init) => net.fetch(url, init), (p) => send('tools:progress', p))
  const ffmpeg = new Ffmpeg(tools.ffmpegPath)
  const youtube = new YoutubeClient(tools, () => settings.get(), inlineImage)
  const importer = new Importer(library, ffmpeg, youtube)
  const programs = (name: string): string => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'resources', name, `${{ win32: 'win', darwin: 'mac' }[process.platform as string] ?? process.platform}-${process.arch}`))
  const voice = new Voice(programs('voice'), at('voice'), (url, init) => net.fetch(url, init), (p) => send('voice:progress', p))
  const lessons = new Lessons(at('lessons.jsonl'))
  await lessons.load()
  const review = new Review(at('review.jsonl'))
  await review.load()
  const looped = new Looped(at('looped.jsonl'))
  await looped.load()
  const wordTries = new WordTries(at('word-tries.jsonl'))
  await wordTries.load()
  const playlist = new Playlist(at('playlist.json'))
  await playlist.load()
  const speakers = new Speakers(at('speakers.json'), (all) => send('speakers:change', all))
  await speakers.load()
  const books = new Books(at('books'), (all) => send('books:change', all), smallCover)
  await books.load()
  const bookSpeech = new BookSpeech({ library, importer, voice, review: review.log, reviewFile: at('review.jsonl'), files: ['takes/takes.jsonl', 'looped.jsonl', 'playlist.json', 'speakers.json'].map((f) => at(f)) })
  await bookSpeech.tidy().catch((e) => console.error('Old sentences could not be removed', e))
  const dictionaries = new Dictionaries(at('dictionaries'), convertInWorker, (all) => send('dictionaries:change', all), (p) => send('dictionaries:progress', p))
  await dictionaries.load()
  const pictures = new Pictures(at('pictures'), (all) => send('pictures:change', all))
  await pictures.load()
  const web = (url: string, init?: RequestInit): Promise<Response> => net.fetch(url, { ...init, credentials: 'omit' })
  const drawings = new Drawings(new WordCache(at('drawings'), 500), web)
  const recordings = new Recordings(new WordCache(at('recordings'), 3000), web)
  await Promise.all([drawings.load(), recordings.load()])
  const pictureWeb = new PictureWeb(() => win, (e) => send('pictures:web', e))
  const whisper = new Whisper(
    programs('whisper'),
    at('models'), app.getPath('temp'), () => settings.get(), (url, init) => net.fetch(url, init), (p) => send('whisper:progress', p),
  )
  const transcribe = async ({ mediaId, want, trackId, early }: Extract<JobSpec, { type: 'transcribe' }>, ctx: JobContext): Promise<JobOutcome> => {
    if (early && !(await whisper.status()).active) {
      ctx.update({ stage: 'installing-tools' })
      await whisper.setUp(ctx.signal, (progress) => ctx.update({ progress }))
      ctx.update({ stage: 'listening' })
    }
    const model = await whisper.modelId()
    const wav = library.filePath(mediaId, ANALYSIS_FILE)
    if (!wav) throw new UserError('This item is no longer in the library.')
    let heard = (await library.loadTranscript(mediaId, model)) as Transcript | null
    if (heard?.version !== 1) {
      heard = await whisper.transcribe(wav, { signal: ctx.signal, onProgress: (progress) => ctx.update({ progress }) })
      await library.saveTranscript(mediaId, model, heard)
    }
    const { words } = heard
    if (!words.length) throw new UserError('Whisper heard no speech in this recording.')
    if (want === 'words') {
      if (!trackId) throw new UserError('This subtitle track no longer exists.')
      const offset = (library.get(mediaId)?.subtitles.find((t) => t.id === trackId)?.offsetMs ?? 0) / 1000
      let timed = 0
      await library.setTimed(mediaId, trackId, (cues) => {
        // the lines in the file are without the nudge, the sound is not
        const done = timeWords(cues, words.map((w) => ({ ...w, start: w.start - offset, end: w.end - offset })))
        timed = done.timed
        return done.cues
      })
      return { mediaId, notes: [`Timed the words of ${timed} lines`] }
    }
    const lines = linesFrom(heard)
    if (!lines.length) throw new UserError('Whisper heard no speech in this recording.')
    const { trackId: made } = await library.addWritten(mediaId, 'Japanese (Whisper)', lines, settings.get().whisperPhrases)
    // Subtitles that a person wrote are the better ones to practise with, unless Whisper's were asked for on the spot.
    const now = library.get(mediaId)
    const byPerson = now?.subtitles.some((t) => t.id === now.activeSubtitleId && t.origin === 'youtube' && t.lang.startsWith('ja'))
    if (!early || !byPerson) await library.update(mediaId, { activeSubtitleId: made })
    return { mediaId }
  }
  /** The recording is ready to practise at once; Whisper's work is a job of its own that can fail or be stopped without it. */
  const download = async (request: DownloadRequest, ctx: JobContext): Promise<JobOutcome> => {
    const done = await importer.download(request, ctx)
    const item = library.get(done.mediaId)
    const written = item?.subtitles.some((t) => t.origin === 'whisper') || jobs.busyWith(done.mediaId)
    if (request.transcribe && item && !written) jobs.add({ type: 'transcribe', mediaId: item.id, want: 'subtitles', early: true }, item.title)
    return done
  }
  const vault: Vault = {
    // 'basic_text' is what Chromium falls back to without a password store: a fixed key that protects nothing
    available: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    lock: (text) => safeStorage.encryptString(text).toString('base64'),
    open: (locked) => safeStorage.decryptString(Buffer.from(locked, 'base64')),
  }
  const jellyfin = new Jellyfin({
    file: at('jellyfin.json'), version: app.getVersion(), library, ffmpeg, enabled: () => settings.get().jellyfin, changed: (s) => send('jellyfin:change', s),
    fetch: (url, init) => net.fetch(url, { ...init, credentials: 'omit', cache: 'no-store' }),
    vault,
  })
  await jellyfin.load()
  const jimaku = new Jimaku({
    file: at('jimaku.json'), version: app.getVersion(), vault, library, enabled: () => partOn(settings.get(), 'jimaku'), settled: jellyfin.settled,
    fetch: (url, init) => net.fetch(url, { ...init, credentials: 'omit', cache: 'no-store' }),
    known: async (item) => (item.source.type === 'jellyfin' ? jellyfin.about(item) : undefined),
  })
  await jimaku.load()
  const signs = new Signs({ library, ffmpeg, jellyfin })
  void jellyfin.checkSounds()
  const anki = new Anki(() => settings.get().anki, library, ffmpeg, app.getPath('temp'), {
    dictionaries, remote: (id) => jellyfin.localUrl(id),
    say: async (text) => { const s = await voice.status(); return s.ok && s.installed ? (await voice.say(text, voiceStyle(settings.get().voiceStyle))).wav : null },
    sayWord: async (w) => {
      const real = settings.get().wordRecordings ? await recordings.find(w.word, w.kana, w.also) : null
      if (real) return Buffer.from(real.bytes)
      if (w.accent === undefined) return null // the voice would have to guess
      const said = { ...w, accent: w.accent }
      const s = await voice.status(); return s.ok && s.installed ? (await voice.sayWord(cleanWord(said), voiceStyle(settings.get().voiceStyle))).wav : null
    },
    picture: (word, kana) => { const s = settings.get(); return s.wordPictures && s.pictureOnCards ? pictures.pathFor(word, kana) ?? (s.pictureAuto ? drawings.pathFor(word) : undefined) : undefined },
    dir: at('anki-waiting'), changed: (e) => send('anki:change', e), touched: () => known.touched(), then: (t) => known.follow(t), back: (t, before) => known.takeBack(t, before),
  })
  const known = new Known({
    dir: at('known'), call: anki.call, changed: (e) => send('known:change', e),
    settings: () => { const s = settings.get(); return { on: s.knownWords, anki: s.knownFromAnki, deck: s.knownDeck, fields: s.knownFields } },
  })
  await Promise.all([anki.load(), known.load()])
  const updates = new Updates({
    file: at('updates.json'), current: app.getVersion(), appImage: app.isPackaged && process.platform === 'linux' ? process.env.APPIMAGE : undefined,
    installers: installedOnWindows() ? at('update') : undefined, enabled: () => settings.get().checkUpdates,
    fetch: (url, init) => net.fetch(url, { ...init, credentials: 'omit' }), changed: (s) => send('updates:change', s),
    restart: (path) => {
      // The installer waits for this window to close, and opens the new version itself.
      if (process.platform === 'win32') { spawn(path, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('The installer could not be started', e)).unref(); return app.quit() }
      app.relaunch({ execPath: path, args: process.argv.slice(1).filter((a) => a.startsWith('--')) })
      app.quit()
    },
  })
  await updates.load()
  const work = (spec: JobSpec, ctx: JobContext): Promise<JobOutcome> => (spec.type === 'download' ? download(spec.request, ctx) : spec.type === 'transcribe' ? transcribe(spec, ctx) : spec.type === 'jellyfin' ? jellyfin.prepare(spec.mediaId, ctx) : importer.importLocal(spec.path, ctx))
  const asbplayer = new Asbplayer(new Collector(library, ffmpeg), (s) => send('asbplayer:change', s))
  const followSettings = (): Promise<void> => asbplayer.apply(settings.get().asbplayer && partOn(settings.get(), 'asbplayer'), settings.get().asbplayerPort)
  const jobsChanged = throttled(100, () => send('jobs:change', jobs.list()))
  const jobs = new Jobs(at('jobs.json'), work, () => jobsChanged())
  await jobs.load()
  await followSettings()
  await seedSample(importer, library, at('state.json'))

  serveMedia({ item: (id, name) => library.filePath(id, name), take: (id) => takes.audioPath(id), picture: (id, path) => dictionaries.image(id, path), book: (id, name) => books.image(id, name), font: (id) => signs.font(id), wordPicture: (file) => pictures.path(file) ?? drawings.path(file), jellyfin: (...a) => jellyfin.serve(...a) })
  if (DEV_URL) devPolicy(session.defaultSession, DEV_URL)
  else serveApp(join(import.meta.dirname, '../renderer'))
  lockPermissions()

  const pick = async (options: OpenDialogOptions): Promise<string[]> => {
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return r.canceled ? [] : r.filePaths
  }

  /** the only paths the page may have shown */
  const savedFiles = new Set<string>()

  const importPaths = async (paths: string[]): Promise<Job[]> => {
    const files: string[] = []
    for (const p of paths.map(checkPath)) {
      // a dropped folder means everything in it
      if ((await stat(p).catch(() => null))?.isDirectory()) files.push(...(await scanFolder(p, () => undefined)).map((f) => f.path))
      else files.push(p)
    }
    if (!files.length) throw new UserError('There are no video or audio files in this folder.')
    return Promise.all(
      [...new Set(files)].map(async (path) => {
        const spec: JobSpec = { type: 'import', path }
        const title = basename(path, extname(path))
        const known = library.findLocal(path)
        if (known) return jobs.addFinished(spec, known.title, { mediaId: known.id })
        if (SUBTITLE_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())) return jobs.addFinished(spec, basename(path), { error: 'This is a subtitle file. Open a video or audio file first, then add it there.' })
        if (!mediaKind(path)) return jobs.addFinished(spec, basename(path), { error: "This kind of file isn't video or audio." })
        return jobs.add(spec, title)
      }),
    )
  }

  const api: MainApi = {
    settings: {
      get: async () => settings.get(),
      set: async (patch) => {
        if ('whisperGpu' in patch) whisper.retryGpu()
        const before = settings.get()
        const next = await settings.set(patch)
        if (Object.keys(patch).some((k) => k.startsWith('known'))) known.settingsChanged(before)
        if ('asbplayer' in patch || 'asbplayerPort' in patch || 'partsOff' in patch) await followSettings()
        return next
      },
    },
    dialogs: {
      pickMedia: () =>
        pick({
          title: 'Add video or audio',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Video and audio', extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS] }, { name: 'All files', extensions: ['*'] }],
        }),
      pickSubtitles: () => pick({ title: 'Add subtitles', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Subtitles', extensions: SUBTITLE_EXTENSIONS }, { name: 'All files', extensions: ['*'] }] }),
      pickFolder: async () => (await pick({ title: 'Choose a folder', properties: ['openDirectory', 'createDirectory'] }))[0] ?? null,
      pickExecutable: async () =>
        (await pick({ title: 'Choose a program', properties: ['openFile', 'showHiddenFiles'], ...(process.platform === 'win32' ? { filters: [{ name: 'Programs', extensions: ['exe'] }] } : {}) }))[0] ?? null,
    },
    library: {
      list: () => library.refresh(),
      get: async (id) => library.get(id),
      update: (id, patch) => library.update(id, patch),
      remove: async (id) => {
        await library.remove(id)
        await takes.dropAudio(id)
      },
      addSample: () => addSample(importer, library),
      scanFolder: (dir) => scanFolder(checkPath(dir), (p) => library.findLocal(p)?.id),
      importLocal: importPaths,
      showInFolder: async (id) => {
        const { path } = library.playable(id)
        if (!existsSync(path)) throw new UserError("The original file can't be found. It may have been moved or deleted.")
        shell.showItemInFolder(path)
      },
      findAgain: async (id) => {
        const item = library.get(id)
        if (!item) throw new UserError('This item is no longer in the library.')
        const [path] = await pick({
          title: `Find “${item.title}” again`,
          properties: ['openFile'],
          filters: [{ name: 'Video and audio', extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS] }, { name: 'All files', extensions: ['*'] }],
        })
        return path ? importer.findAgain(item, checkPath(path)) : null
      },
    },
    youtube: {
      probe: (url) => youtube.probe(url),
      download: async (req) => {
        const request: DownloadRequest = {
          url: checkUrl(req.url), kind: req.kind === 'audio' ? 'audio' : 'video', title: req.title, maxHeight: req.maxHeight,
          subtitles: (req.subtitles ?? []).filter((s) => /^[\w.-]{1,64}$/.test(s.lang)).map((s) => ({ lang: s.lang, auto: !!s.auto })),
          ...(req.transcribe ? { transcribe: true } : {}),
        }
        return jobs.add({ type: 'download', request }, req.title?.trim() || request.url)
      },
      fetchSubtitles: async (mediaId, subs) => {
        const item = library.get(mediaId)
        if (!item) throw new UserError('This item is no longer in the library.')
        return (await importer.fetchSubtitles(item, subs.filter((s) => /^[\w.-]{1,64}$/.test(s.lang)))).item
      },
    },
    jobs: {
      list: async () => jobs.list(),
      cancel: (id) => jobs.cancel(id),
      retry: async (id) => jobs.retry(id),
      dismiss: (id) => jobs.dismiss(id),
    },
    subtitles: {
      cues: (mediaId, trackId) => library.cues(mediaId, trackId),
      addFiles: async (mediaId, paths) => {
        const item = library.playable(mediaId)
        const stem = item.path ? basename(item.path, extname(item.path)) : item.title
        const subs = await Promise.all(paths.map((p) => readSubtitleFile(checkPath(p), stem)))
        return library.addTracks(mediaId, subs)
      },
      saveCues: (mediaId, label, lang, cues, replace) => library.saveCues(mediaId, label, lang, cues, replace),
      setOffset: (mediaId, trackId, ms) => library.setOffset(mediaId, trackId, ms),
      saveReadings: (mediaId, line) => library.readings.save(mediaId, line),
      remove: (mediaId, trackId) => library.removeTrack(mediaId, trackId),
      restore: (mediaId, trackId) => library.restoreTrack(mediaId, trackId),
      saveFile: async (mediaId, trackId) => {
        const text = toSrt(await library.cues(mediaId, trackId))
        if (!text) throw new UserError('These lines have no text to save.')
        const item = library.playable(mediaId)
        const lang = library.get(mediaId)?.subtitles.find((t) => t.id === trackId)?.lang ?? 'und'
        const own = item.path && library.get(mediaId)?.source.type === 'local' && existsSync(item.path) ? item.path : undefined
        const dir = own ? dirname(own) : app.getPath('downloads')
        const free = (folder: string, stem: string, l: string): string => join(folder, srtName(stem, l, (n) => existsSync(join(folder, n))))
        const options: SaveDialogOptions = { title: 'Save subtitles', defaultPath: free(dir, own ? basename(own, extname(own)) : item.title, lang), filters: [{ name: 'Subtitles', extensions: ['srt'] }], properties: ['createDirectory', 'showOverwriteConfirmation'] }
        const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
        if (r.canceled || !r.filePath) return null
        // a name typed without .srt gets it; the dialog didn't ask about that name, so it must be a free one
        const path = /\.srt$/i.test(r.filePath) ? r.filePath : free(dirname(r.filePath), basename(r.filePath), 'und')
        await writeFile(path, text, 'utf8')
        savedFiles.add(path)
        return path
      },
      showFile: async (path) => {
        if (!savedFiles.has(path) || !existsSync(path)) throw new UserError("This file can't be found. It may have been moved or deleted.")
        shell.showItemInFolder(path)
      },
    },
    signs: {
      list: (mediaId) => signs.list(mediaId),
      draw: (mediaId, trackId, want) => signs.draw(mediaId, trackId, want === 'signs' ? 'signs' : 'all'),
    },
    analysis: {
      load: (id) => library.loadAnalysis(id),
      save: (id, value) => library.saveAnalysis(id, value),
    },
    takes: {
      save: (meta, wav) => takes.save(meta, settings.get().saveTakes ? wav : null),
      list: async (filter) => takes.list(filter),
      remove: (id) => takes.remove(id),
    },
    tools: {
      status: () => tools.status(),
      installYtdlp: async () => {
        await tools.installYtdlp()
        return tools.status()
      },
    },
    whisper: {
      status: () => whisper.status(),
      install: async (model) => {
        await whisper.install(model)
        await settings.set({ whisperModel: model })
        return whisper.status()
      },
      cancelInstall: async () => {
        await whisper.cancelInstall()
        return whisper.status()
      },
      remove: async (model) => {
        await whisper.remove(model)
        return whisper.status()
      },
      transcribe: async (mediaId, want, trackId) => {
        const item = library.get(mediaId)
        if (!item) throw new UserError('This item is no longer in the library.')
        if (item.watchOnly) throw new UserError('Press Practice first, so that Yokuyo gets the sound from Jellyfin.')
        await whisper.modelId() // says what is missing before anything is queued
        return jobs.add({ type: 'transcribe', mediaId, want: want === 'words' ? 'words' : 'subtitles', ...(want === 'words' ? { trackId } : {}) }, item.title)
      },
      hear: (wav) => whisper.hear(new Uint8Array(wav)),
    },
    voice: {
      status: () => voice.status(),
      install: async () => {
        await voice.install()
        return voice.status()
      },
      cancelInstall: async () => {
        await voice.cancelInstall()
        return voice.status()
      },
      remove: async () => {
        await voice.remove()
        return voice.status()
      },
      read: (text, style) => voice.read(String(text), voiceStyle(style)),
      sentence: async (text, style, accents) => {
        const { wav, cues } = await voice.say(String(text), voiceStyle(style), accents)
        return { wav: wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer, cue: cues[0] }
      },
      word: async (word, style) => { const { wav } = await voice.sayWord(cleanWord(word), voiceStyle(style)); return wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer },
      sayWord: async (word, style) => { const w = cleanWord(word); return importer.addSpeech(wordText(w), voiceStyle(style), await voice.sayWord(w, voiceStyle(style))) },
      say: async (text, style, accents, book) => book ? bookSpeech.say(String(text).trim(), voiceStyle(style), book) : importer.addSpeech(String(text).trim(), voiceStyle(style), await voice.say(String(text), voiceStyle(style), accents)),
    },
    asbplayer: {
      status: async () => asbplayer.status(),
      videos: () => asbplayer.videos(),
      lines: (id) => asbplayer.lines(String(id)),
      position: (id) => asbplayer.position(String(id)),
      take: (id, key, again) => asbplayer.take(String(id), String(key), again === true),
      mined: () => asbplayer.mined(),
      takeMined: (id) => asbplayer.takeMined(String(id)),
    },
    lessons: {
      answers: async () => lessons.answers(),
      save: (answer) => lessons.save(answer),
    },
    speakers: {
      list: async () => speakers.list(),
      add: (name, mediaIds) => speakers.add(name, mediaIds),
      update: (id, patch) => speakers.update(id, patch ?? {}),
      remove: (id) => speakers.remove(id),
    },
    dictionaries: {
      list: async () => dictionaries.list(),
      add: async (paths) => {
        const files = paths ?? (await pick({ title: 'Add a dictionary', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Yomitan dictionaries', extensions: ['zip', 'json'] }] }))
        return files.length ? dictionaries.add(files.map(checkPath)) : null
      },
      cancelAdd: async () => dictionaries.cancelAdd(),
      enable: (id, enabled) => dictionaries.enable(id, enabled === true),
      move: (id, by) => dictionaries.move(id, Number(by) || 0),
      remove: (id) => dictionaries.remove(id),
      lookup: async (words, kana) => dictionaries.lookup(words, String(kana)),
      search: async (text, limit) => dictionaries.search(text, limit),
      known: async (words) => dictionaries.known(words),
      define: (word, kana, text, was) => dictionaries.define(word, kana, text, was),
      glosses: async (words) => dictionaries.glosses(words),
    },
    playlist: { list: async () => playlist.list(), save: (lines) => playlist.save(lines) },
    wordTries: { list: async () => wordTries.list(), save: (t) => wordTries.save(t) },
    books: {
      list: () => books.list(),
      read: async (paths) => {
        const files = paths ?? (await pick({ title: 'Add books', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Books and texts', extensions: ['epub', 'html', 'htm', 'xhtml', 'txt'] }, { name: 'All files', extensions: ['*'] }] }))
        return books.read(files.map(checkPath))
      },
      save: (book, sourceId) => books.save(book, sourceId),
      decode: (id, encoding) => books.decode(id, encoding),
      forget: (id) => books.forget(id),
      chapter: (id, index) => books.chapter(id, index),
      update: (id, patch) => books.update(id, patch),
      remove: (id) => books.remove(id),
      search: (id, text) => books.search(id, text),
      words: (id) => books.words(id),
      saveWords: (id, words) => books.saveWords(id, words),
    },
    pictures: {
      list: async () => pictures.list(),
      save: (word, kana, jpeg, from) => pictures.save(word, kana, jpeg, from),
      remove: (word, kana) => pictures.remove(word, kana),
      restore: (picture) => pictures.restore(picture),
      clipboard: async () => {
        for (const item of await clipboard.read()) {
          const type = item.types.find((t) => t.startsWith('image/'))
          if (type) return { bytes: await ((await item.getType(type)) as Blob).arrayBuffer(), type }
        }
        const url = (await clipboard.readText()).trim()
        return /^https?:\/\/\S+$/i.test(url) ? fetchPicture((u, init) => net.fetch(u, init), url) : null
      },
      fetch: (url) => fetchPicture((u, init) => net.fetch(u, init), String(url)),
      search: (text, meaning) => searchPictures((u, init) => net.fetch(u, init), inlineImage, String(text), String(meaning ?? '')),
      auto: async (word) => { const s = settings.get(); return s.wordPictures && s.pictureAuto ? drawings.find(String(word)) : null },
      notThis: (word) => drawings.never(String(word)),
      openWeb: (o) => pictureWeb.open(o),
      placeWeb: async (rect) => pictureWeb.place(rect),
      goWeb: (site, text) => pictureWeb.go(site, text),
      backWeb: async () => pictureWeb.back(),
      closeWeb: async () => pictureWeb.close(),
    },
    recordings: { find: async (word, kana, also) => (settings.get().wordRecordings ? recordings.find(String(word), String(kana), also) : null) },
    review: {
      log: async () => review.log(),
      save: (entry) => review.save(entry),
    },
    looped: {
      log: async () => looped.log(),
      save: (entry) => looped.save(entry),
    },
    anki: {
      ping: () => anki.ping(),
      decks: () => anki.decks(),
      noteTypes: () => anki.noteTypes(),
      fields: (n) => anki.fields(n),
      suggestFields: (n) => anki.suggestFields(n),
      send: (req) => anki.send(req),
      preview: (req) => anki.preview(req),
      about: (word) => anki.about(word),
      stills: (id, times) => anki.stills(id, times),
      undo: (token) => anki.undo(token),
      setUp: () => anki.setUp(),
      check: () => anki.check(),
      waiting: async () => anki.waiting(),
      sendWaiting: (id, duplicates) => anki.sendWaiting(id, duplicates),
      dropWaiting: (id) => anki.dropWaiting(id),
      show: (id) => anki.show(id),
      find: (words) => anki.find(words),
      findAll: (words) => anki.findAll(words),
    },
    known: {
      words: async () => known.words(),
      status: async () => known.status(),
      mark: (word, level) => known.mark(word, level),
      link: (word, parent) => known.link(word, parent),
      importAsb: async (path) => {
        const file = path ?? (await pick({ title: 'Words from asbplayer', properties: ['openFile'], filters: [{ name: 'Words from asbplayer', extensions: ['json'] }] }))[0]
        return file ? known.importAsb(checkPath(file)) : null
      },
      forgetAsb: () => known.forgetAsb(),
      readList: async (path) => {
        const file = path ?? (await pick({ title: 'A list of words', properties: ['openFile'], filters: [{ name: 'Lists of words', extensions: LIST_EXTENSIONS }] }))[0]
        return file ? readListFile(checkPath(file)) : null
      },
      addList: (words) => known.addList(words),
      undoList: () => known.undoList(),
      forgetList: () => known.forgetList(),
      refreshAnki: () => known.refreshAnki(),
    },
    jellyfin: {
      status: async () => jellyfin.status(),
      signIn: (o) => jellyfin.signIn(o),
      quickStart: (url) => jellyfin.quickStart(url),
      quickWait: () => jellyfin.quickWait(),
      quickStop: async () => jellyfin.quickStop(),
      signOut: () => jellyfin.signOut(),
      home: () => jellyfin.home(),
      browse: (o) => jellyfin.browse(o ?? {}),
      open: (id) => jellyfin.open(id),
      prepare: async (mediaId) => {
        const item = library.get(mediaId)
        if (item?.source.type !== 'jellyfin') throw new UserError('This item is no longer in the library.')
        return jobs.add({ type: 'jellyfin', mediaId }, item.title)
      },
      report: (mediaId, r) => jellyfin.report(mediaId, r),
      sound: (mediaId, from, sec) => jellyfin.sound(mediaId, from, sec),
    },
    jimaku: {
      status: async () => jimaku.status(),
      setKey: async (key) => { const now = await jimaku.setKey(key); send('jimaku:change', now); return now },
      forgetKey: async () => { const now = await jimaku.forgetKey(); send('jimaku:change', now); return now },
      find: (mediaId, query) => jimaku.find(mediaId, query),
      files: (mediaId, entry, episode) => jimaku.files(mediaId, entry, episode),
      add: (mediaId, o) => jimaku.add(mediaId, { entry: Number(o?.entry), name: String(o?.name), ...(typeof o?.inside === 'string' ? { inside: o.inside } : {}), ...(Number.isInteger(o?.episode) ? { episode: o.episode } : {}) }),
      auto: (mediaId) => jimaku.auto(mediaId),
    },
    updates: {
      status: async () => updates.status(),
      check: () => updates.check(),
      skip: (version) => updates.skip(version),
      install: () => updates.install(),
      cancel: () => updates.cancel(),
      restart: () => updates.restart(),
    },
    app: { openExternal, about: () => about(app.getVersion()) },
  }

  const table = new Map<string, (...args: never[]) => Promise<unknown>>()
  for (const [group, methods] of Object.entries(api)) for (const [name, fn] of Object.entries(methods)) table.set(`${group}.${name}`, fn as (...args: never[]) => Promise<unknown>)
  ipcMain.handle(CALL, async (event, path: string, args: unknown[]): Promise<Reply> => {
    const fn = table.get(path)
    if (!fn || !isOurs(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return { ok: false, error: 'Not allowed' }
    try {
      return { ok: true, value: await fn(...((Array.isArray(args) ? args : []) as never[])) }
    } catch (e) {
      if (!(e instanceof UserError)) console.error(path, e)
      return { ok: false, error: plainMessage(e) }
    }
  })

  const open = async (): Promise<void> => {
    win = await createWindow(at('window.json'), settings.get().theme)
    win.on('closed', () => (win = undefined))
    win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) pictureWeb.close() })
    await win.loadURL(DEV_URL ?? APP_URL)
  }
  app.on('activate', () => {
    if (!win) void open()
  })
  app.on('second-instance', () => {
    if (!win) return void open()
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  let quitting = false
  app.on('before-quit', (e) => {
    if (quitting) return
    e.preventDefault()
    quitting = true
    dictionaries.closeAll()
    void asbplayer.close()
    jellyfin.close()
    anki.close()
    known.close()
    updates.close()
    // clean up, but never keep someone waiting for a stuck program
    const patience = new Promise((r) => setTimeout(r, 4000))
    void Promise.race([Promise.all([jobs.close(), whisper.cancelInstall(), voice.cancelInstall()]).then(flushWrites), patience]).finally(() => {
      killAll()
      app.quit()
    })
  })
  await open()
  updates.watch()
}

function checkPath(p: unknown): string {
  if (typeof p !== 'string' || !isAbsolute(p) || p.includes('\0')) throw new UserError("That isn't a file on this computer.")
  return resolve(p)
}

/** Put in place by the installer, so that the next one can take over. */
const installedOnWindows = (): boolean => process.platform === 'win32' && app.isPackaged && existsSync(join(dirname(process.execPath), 'Uninstall Yokuyo.exe'))

/** Big enough for the page of one book on a sharp screen. */
function smallCover(bytes: Buffer): Buffer | null {
  const image = nativeImage.createFromBuffer(bytes)
  return image.isEmpty() || image.getSize().height <= 900 ? null : image.resize({ height: 900, quality: 'best' }).toJPEG(86)
}

/** Once, on the first start: deleting the lesson is final. */
async function seedSample(importer: Importer, library: Library, stateFile: string): Promise<void> {
  const state = (await readJson<{ sampleSeeded?: boolean }>(stateFile)) ?? {}
  if (state.sampleSeeded || library.list().some((i) => i.source.type === 'sample')) return
  try {
    await addSample(importer, library)
    await writeJson(stateFile, { ...state, sampleSeeded: true })
  } catch (e) {
    console.error('The starter lesson could not be added', e)
  }
}
async function addSample(importer: Importer, library: Library): Promise<void> {
  if (library.list().some((i) => i.source.type === 'sample')) return
  const folder = [join(import.meta.dirname, '../renderer/sample'), join(app.getAppPath(), 'public/sample')].find((d) => existsSync(join(d, 'first-lines.json')))
  if (!folder) throw new UserError('The starter lesson is missing from this copy of Yokuyo.')
  await importer.seedSample(folder)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('window-all-closed', () => app.quit())
  app.on('web-contents-created', (_e, contents) => lockNavigation(contents))
  app.whenReady().then(start).catch((e) => {
    console.error(e)
    dialog.showErrorBox("Yokuyo couldn't start", plainMessage(e))
    app.exit(1)
  })
}
