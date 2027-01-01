/** window.yokuyo for a plain browser. Everything lives in memory; nothing is downloaded or saved. */
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { blockText, chapterChars, type Book, type BookChapter, type BookWords } from '@shared/books'
import type { Cue, Dictionary, JellyfinStatus, Job, KnownWords, LessonAnswer, LoopedEntry, ReviewEntry, MediaItem, PlaylistLine, ProbeResult, Settings, Speaker, SubtitleTrack, TakeMeta, UpdateStatus, WhisperModelId, WordTry, YokuyoApi } from '@shared/types'
import { splitMorae } from '@/lib/kana'

const WAV = '/sample/first-lines.wav'
const DAY = 86_400_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const LONG = [
  '昨日友達と一緒に新しい映画を見に行ったんだけど、すごく楽しくて、帰りの電車に乗る駅を間違えちゃって大変だったんだよ、本当に。',
  'だから言ったでしょう、ちゃんと確かめてから行ったほうがいいって。',
  'えっ、うそ。',
  'きょうちょっとちゅうちょしちゃったけど、しゅっぱつしようかなってきゅうにおもったんだ。',
]

const track = (id: string, lang: string, label: string, origin: SubtitleTrack['origin']): SubtitleTrack => ({ id, lang, label, origin, offsetMs: 0 })

export function createMockApi(): YokuyoApi {
  const q = new URLSearchParams(location.search)
  const now = Date.now()
  let settings: Settings = { ...DEFAULT_SETTINGS, onboarded: !q.has('welcome'), theme: (q.get('theme') as Settings['theme']) ?? 'dark', ...(q.has('anki') ? { anki: { ...DEFAULT_SETTINGS.anki, enabled: true, deck: '日本語', noteType: 'Kiku', fields: {} } } : {}) }
  const base = { mediaUrl: WAV, analysisUrl: WAV, durationSec: 27.9, takeCount: 0, addedAt: now - 9 * DAY }
  const pair = (o: SubtitleTrack['origin']) => [track('ja', 'ja', 'Japanese', o), track('en', 'en', 'English', o)]
  let items: MediaItem[] = [
    { ...base, id: 'sample', title: 'First lines', kind: 'audio', source: { type: 'sample' }, subtitles: pair('sample'), activeSubtitleId: 'ja', translationSubtitleId: 'en' },
  ]
  if (!q.has('fresh')) {
    items[0] = { ...items[0], bestScore: 91.4, takeCount: 14, lastOpenedAt: now - 2 * DAY, lastPositionSec: 9 }
    items.push(
      { ...base, id: 'video', title: '【朝の散歩】下町の商店街でおばあちゃんと話してみた、ゆっくり聞き取れる日本語の会話', kind: 'video', source: { type: 'youtube', url: 'https://youtu.be/x', videoId: 'x', channel: 'まちあるきチャンネル' }, mediaUrl: '/sample/dev-clip.webm', subtitles: pair('youtube'), activeSubtitleId: 'ja', translationSubtitleId: 'en', lastOpenedAt: now - 3 * 3600_000, lastPositionSec: 13.5, bestScore: 78, takeCount: 6, addedAt: now - 3 * DAY },
      { ...base, id: 'dense', title: '早口の雑談、長い文だらけ', kind: 'audio', source: { type: 'local', path: '/home/me/audio/zatsudan.mp3' }, subtitles: [track('long', 'ja', 'zatsudan.ja.srt', 'local')], activeSubtitleId: 'long', addedAt: now - DAY },
      { ...base, id: 'radio', title: '深夜ラジオ 第142回', kind: 'audio', durationSec: 10_800, source: { type: 'youtube', url: 'https://youtu.be/y', videoId: 'y', channel: '深夜の声' }, subtitles: [track('hours', 'ja', 'Japanese', 'youtube-auto')], activeSubtitleId: 'hours', addedAt: now - 2 * DAY },
      { ...base, id: 'bare', title: 'Voice memo from Osaka.m4a', kind: 'audio', source: { type: 'local', path: '/home/me/memo.m4a' }, subtitles: [], addedAt: now - 5 * DAY },
    )
  }
  let jobs: Job[] = q.has('fresh') ? [] : [
    { id: 'j1', kind: 'download', title: '電車で聞こえるアナウンスを全部まねしてみる', stage: 'downloading', progress: 0.42, speed: '3.1 MB/s', eta: '0:24', createdAt: now },
    { id: 'j2', kind: 'download', title: '落語入門「寿限無」', stage: 'error', error: 'YouTube says this video is private. Try another link, or use your YouTube login in Settings.', errorDetail: 'ERROR: [youtube] abc: Private video. Sign in if you have been granted access', createdAt: now },
  ]
  const itemCbs = new Set<(i: MediaItem[]) => void>()
  const jobCbs = new Set<(j: Job[]) => void>()
  const takeCbs = new Set<() => void>()
  const tell = () => { itemCbs.forEach((f) => f([...items])); jobCbs.forEach((f) => f([...jobs])) }
  const change = (id: string, p: Partial<MediaItem>) => {
    items = items.map((i) => (i.id === id ? { ...i, ...p } : i))
    tell()
    return items.find((i) => i.id === id)!
  }
  const cues = new Map<string, Cue[]>()
  const ready = (async () => {
    const rows = (await (await fetch('/sample/first-lines.json')).json()) as { start: number; end: number; ja: string; en: string }[]
    cues.set('ja', rows.map((r, i) => ({ id: `s${i}`, start: r.start, end: r.end, text: r.ja })))
    cues.set('en', rows.map((r, i) => ({ id: `t${i}`, start: r.start, end: r.end, text: r.en })))
    cues.set('long', [[0.8, 7.9], [8.9, 12.06], [13.06, 13.8], [17.68, 24.28]].map(([start, end], i) => ({ id: `l${i}`, start, end, text: LONG[i] })))
    cues.set('hours', Array.from({ length: 5200 }, (_, i) => ({ id: `h${i}`, start: i * 2.07 + 0.8, end: i * 2.07 + 2.6, text: rows[i % 8].ja + (i % 5 === 0 ? LONG[1] : '') })))
  })()

  const texts = ['おはようございます。', '今日はいい天気ですね。', 'すみません、駅はどこですか。', '橋の端を歩かないでください。', 'ゆっくり話してもらえますか。']
  // The kana as the line writes them, so that the takes count for the graph by word.
  const kana = ['おはようございます', 'きょうはいいてんきですね', 'すみませんえきはどこですか', 'はしのはしをあるかないでください', 'ゆっくりはなしてもらえますか'].map(splitMorae)
  const habit: Record<string, number> = { お: 0.2, は: 1.9, す: -0.1, き: 4.4, か: 2.6, を: 0.3, で: -2.2, て: 0.9, ん: 3.1, ど: -3.6, り: -1.8 }
  let takes: TakeMeta[] = q.has('fresh') || q.has('notakes') ? [] : Array.from({ length: 64 }, (_, i) => {
    const line = [0, 1, 2, 5, 7][i % 5]
    const total = Math.min(96, 52 + (64 - i) * 0.55 + ((i * 37) % 17))
    return {
      id: `k${i}`, mediaId: 'sample', cueId: `s${line}`, cueText: texts[i % 5], cueStart: [0.8, 2.954, 5.457, 17.679, 25.287][i % 5], cueEnd: 4, mode: 'shadow' as const, total,
      grade: total >= 90 ? 'S' as const : total >= 80 ? 'A' as const : total >= 65 ? 'B' as const : 'C' as const, parts: { melody: total, rhythm: 80, sound: 75 },
      morae: kana[i % 5].map((m, k) => {
        const deltaSt = (i * 3 + k) % 23 === 4 ? undefined : (habit[m] ?? 0.3) + (((i * 13 + k * 7) % 10) - 5) * 0.16
        const refLen = 0.16
        return { kana: m, score: deltaSt === undefined ? 50 : Math.max(0, Math.round(100 - 17 * Math.abs(deltaSt))), deltaSt, refSt: [-2, 2.5, 2, -1.5, -2, 1.5, 3, -0.5, -1, 1, -2, -3, -3.5, -2, -3, -4][k], refLen, len: refLen * (m === 'ん' ? 0.4 : 1) }
      }),
      span: { yours: 5, original: 7 },
      createdAt: now - Math.floor(i / 5) * DAY * (i > 30 ? 1.3 : 1) - (i % 5) * 600_000, audioUrl: i % 3 ? WAV : undefined,
    }
  })

  const probe: ProbeResult = {
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', videoId: 'dQw4w9WgXcQ', title: '駅で道を聞くときの自然な言い方、三つのパターンで練習しよう', channel: 'にほんごの森の声', durationSec: 612, thumbnail: undefined, heights: [1080, 720, 480, 360],
    subtitles: [{ lang: 'ja', label: 'Japanese', auto: false }, { lang: 'ja', label: 'Japanese', auto: true }, { lang: 'en', label: 'English', auto: false }, ...['de', 'fr', 'ko', 'es', 'zh-Hans', 'pt', 'it', 'vi'].map((lang) => ({ lang, label: lang, auto: true }))],
  }

  const installed = new Set<WhisperModelId>(q.has('whisper') ? ['small'] : [])
  const whisperCbs = new Set<(p: { model: WhisperModelId; progress?: number; done?: boolean }) => void>()
  let stopInstall = false
  const whisperStatus = async () => ({
    ok: true, custom: false, gpu: q.has('nogpu') ? { state: 'none' as const } : { state: settings.whisperGpu ? (q.has('gpufail') ? 'failed' as const : 'on' as const) : 'off' as const, name: 'AMD Radeon RX 9060 XT' }, active: installed.has(settings.whisperModel) ? settings.whisperModel : [...installed][0],
    models: ([['small', 487_601_967], ['turbo', 574_041_195], ['medium', 1_533_763_059]] as const).map(([id, sizeBytes]) => ({ id, sizeBytes, installed: installed.has(id), partBytes: 0 })),
  })

  let voiceHere = q.has('voice')
  const voiceCbs = new Set<(p: { progress?: number; done?: boolean }) => void>()
  const voiceStatus = async () => ({ ok: true, installed: voiceHere, sizeBytes: 108_515_329, partBytes: 0, downloading: false })
  const reviewLog: ReviewEntry[] = []
  const loopedLog: LoopedEntry[] = []
  const tries: WordTry[] = []
  let playlist: PlaylistLine[] = q.has('fresh') ? [] : [0, 2].map((i) => ({ id: `l${i}`, mediaId: 'sample', cueId: `s${i}`, cueText: texts[i], cueStart: [0.8, 2.954, 5.457][i], cueEnd: [1.954, 4.457, 7.928][i], addedAt: now }))
  let speakers: Speaker[] = q.has('fresh') || q.has('nospeakers') ? [] : [
    { id: 'p1', name: 'まちあるきチャンネル', mediaIds: ['video', 'sample'], emulate: true, voices: { video: { hz: 214, range: 8.6, pace: 7.9, voiced: 96 }, sample: { hz: 221, range: 9.4, pace: 7.1, voiced: 18 } }, createdAt: now - 6 * DAY },
  ]
  const novel = import('./book.json').then((m) => m.default as unknown as ({ title: string } & BookChapter)[])
  const bookText = new Map<string, BookChapter[]>()
  const bookWords = new Map<string, BookWords>()
  const textOf = async (id: string) => bookText.get(id) ?? (await novel)
  const shelf = (id: string, title: string, author: string, progress: number, days?: number): Book => ({ id, title, author, kind: 'epub', addedAt: now - 9 * DAY, ...(days === undefined ? {} : { openedAt: now - days * DAY }), progress, marks: [], contents: [], chars: [] })
  let books: Book[] = q.has('fresh') ? [] : [shelf('kokoro', 'こころ', '夏目漱石', 0.02, 0), shelf('ginga', '銀河鉄道の夜', '宮沢賢治', 0.64, 1), shelf('neko', '吾輩は猫である', '夏目漱石', 0.08, 3), { ...shelf('rasho', '羅生門', '芥川龍之介', 1, 8), finished: true }, shelf('melos', '走れメロス', '太宰治', 0)]
  void novel.then((n) => { books = books.map((b) => ({ ...b, chars: n.map(chapterChars), contents: n.map((c, chapter) => ({ title: c.title, level: 1, place: { chapter, block: 0, at: 0 } })) })) })
  const bookCbs = new Set<(b: Book[]) => void>()
  const tellBooks = () => bookCbs.forEach((f) => f(books))
  const speakerCbs = new Set<(s: Speaker[]) => void>()
  const putSpeaker = (s: Speaker) => {
    const rest = speakers.map((x) => (x.id === s.id ? s : { ...x, mediaIds: x.mediaIds.filter((id) => !s.mediaIds.includes(id)) }))
    speakers = rest.some((x) => x.id === s.id) ? rest : [...rest, s]
    speakerCbs.forEach((f) => f(speakers))
    return s
  }
  let dictionaries: Dictionary[] = [
    ...(q.has('dicts') ? [
      { id: 'd1', title: 'みほん国語辞典', enabled: true, entries: 84_213, pitches: 0, bytes: 61e6, author: 'みほん', about: '画面を確かめるための見本です。' },
      { id: 'd2', title: '見本アクセント辞典', enabled: true, entries: 0, pitches: 61_020, bytes: 9e6 },
    ] : []),
    { id: 'english', title: 'JMdict', enabled: true, builtIn: true, entries: 0, pitches: 0, bytes: 0 },
  ]
  const dictCbs = new Set<(d: Dictionary[]) => void>()
  const putDicts = (d: Dictionary[]) => { dictionaries = d; dictCbs.forEach((f) => f(d)); return d }
  const lessonAnswers: LessonAnswer[] = q.has('fresh') ? [] : Array.from({ length: 17 }, (_, i) => ({ lesson: i % 3 ? 'pairs' : 'two', clip: 'w000', right: i % 4 > 0, at: now - i * 1000 }))

  const ownKnown: KnownWords['own'] = {}
  const parents: Record<string, string> = {}
  const knownCbs = new Set<Parameters<YokuyoApi['known']['onChange']>[0]>()
  let jelly: JellyfinStatus = { signedIn: q.has('jellyfin') }

  return {
    platform: 'browser',
    pathForFile: (f) => `/dropped/${f.name}`,
    settings: { get: async () => settings, set: async (p) => (settings = { ...settings, ...p }) },
    dialogs: { pickMedia: async () => ['/home/me/new clip.mp4'], pickSubtitles: async () => ['/home/me/subs.srt'], pickFolder: async () => '/home/me/Videos/日本語', pickExecutable: async () => '/usr/bin/yt-dlp' },
    library: {
      list: async () => items,
      get: async (id) => items.find((i) => i.id === id) ?? null,
      update: async (id, p) => change(id, p),
      remove: async (id) => { items = items.filter((i) => i.id !== id); tell() },
      addSample: async () => {},
      scanFolder: async () => { await sleep(300); return [
        { path: '/a/1.mkv', name: 'しろくまカフェ 第01話.mkv', kind: 'video', sizeBytes: 412e6, sidecarSubtitles: ['/a/1.ja.srt'] },
        { path: '/a/2.mkv', name: 'しろくまカフェ 第02話.mkv', kind: 'video', sizeBytes: 1398e6, sidecarSubtitles: ['/a/2.ja.srt', '/a/2.en.srt'] },
        { path: '/a/3.mp3', name: 'NHK ラジオ 朝のニュース 2026-11-30 とても長いファイル名の例として書いておく.mp3', kind: 'audio', sizeBytes: 9e6, sidecarSubtitles: [] },
        { path: '/a/4.m4a', name: 'Voice memo from Osaka.m4a', kind: 'audio', sizeBytes: 2e6, sidecarSubtitles: [], mediaId: 'bare' },
      ] },
      findAgain: async (id) => change(id, { missing: undefined }),
      importLocal: async (paths) => {
        const add = paths.map((p, i): Job => ({ id: `i${Date.now()}${i}`, kind: 'import', title: p.split('/').pop()!, stage: 'preparing', progress: 0.1, createdAt: Date.now() }))
        jobs = [...add, ...jobs]
        tell()
        setTimeout(() => { jobs = jobs.map((j) => (add.some((a) => a.id === j.id) ? { ...j, stage: 'done', mediaId: 'sample' } : j)); tell() }, 1500)
        return add
      },
      showInFolder: async () => {},
      onChange: (cb) => { itemCbs.add(cb); return () => void itemCbs.delete(cb) },
    },
    youtube: {
      probe: async (url) => {
        await sleep(500)
        if (url.includes('bad')) throw new Error('This video is not available. It may have been removed or made private.')
        if (url.includes('list=')) return { ...probe, url, title: 'シャドーイング用プレイリスト', subtitles: [], heights: [], playlist: { title: 'シャドーイング用プレイリスト', entries: Array.from({ length: 14 }, (_, i) => ({ url: `https://youtu.be/p${i}`, title: `第${i + 1}回 今日のひとこと`, durationSec: 90 + i * 31 })) } }
        if (url.includes('bare')) return { ...probe, url, subtitles: [] }
        return { ...probe, url }
      },
      download: async (r) => {
        const j: Job = { id: `d${Date.now()}`, kind: 'download', title: r.title ?? r.url, stage: 'installing-tools', progress: 0.3, createdAt: Date.now() }
        jobs = [j, ...jobs]
        tell()
        return j
      },
      fetchSubtitles: async (id) => { await sleep(400); return items.find((i) => i.id === id)! },
    },
    jobs: {
      list: async () => jobs,
      cancel: async (id) => { jobs = jobs.map((j) => (j.id === id ? { ...j, stage: 'cancelled' } : j)); tell() },
      retry: async (id) => { jobs = jobs.map((j) => (j.id === id ? { ...j, stage: 'queued' } : j)); tell(); return jobs.find((j) => j.id === id)! },
      dismiss: async (id) => { jobs = jobs.filter((j) => j.id !== id); tell() },
      onChange: (cb) => { jobCbs.add(cb); return () => void jobCbs.delete(cb) },
    },
    subtitles: {
      cues: async (id, trackId) => {
        await ready
        const off = (items.find((i) => i.id === id)?.subtitles.find((s) => s.id === trackId)?.offsetMs ?? 0) / 1000
        return (cues.get(trackId) ?? []).map((c) => ({ ...c, start: c.start + off, end: c.end + off }))
      },
      addFiles: async (id, paths) => { const n = track(`f${Date.now()}`, 'ja', paths[0].split('/').pop()!, 'local'); cues.set(n.id, cues.get('ja')!); return change(id, { subtitles: [...items.find((i) => i.id === id)!.subtitles, n] }) },
      saveReadings: async () => {},
      saveCues: async (id, label, lang, list, replace) => {
        const trackId = replace ?? `g${Date.now()}`
        cues.set(trackId, list)
        const own = items.find((i) => i.id === id)!.subtitles
        return { item: change(id, { subtitles: replace ? own : [...own, track(trackId, lang, label, 'generated')] }), trackId }
      },
      saveFile: async () => '/home/me/Downloads/Edited.ja.srt',
      showFile: async () => {},
      setOffset: async (id, t, offsetMs) => change(id, { subtitles: items.find((i) => i.id === id)!.subtitles.map((s) => (s.id === t ? { ...s, offsetMs } : s)) }),
      remove: async (id, t) => change(id, { subtitles: items.find((i) => i.id === id)!.subtitles.filter((s) => s.id !== t) }),
      restore: async (id) => items.find((i) => i.id === id)!,
    },
    signs: { list: async () => [], draw: async () => ({ ass: '', fonts: [], lines: [] }) },
  analysis: { load: async () => null, save: async () => {} },
    takes: {
      save: async (m, wav) => { const t: TakeMeta = { ...m, id: `n${Date.now()}`, createdAt: Date.now(), audioUrl: wav ? URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })) : undefined }; takes = [t, ...takes]; takeCbs.forEach((f) => f()); return t },
      list: async (f) => takes.filter((t) => !f?.mediaId || t.mediaId === f.mediaId),
      remove: async (id) => { takes = takes.filter((t) => t.id !== id); takeCbs.forEach((f) => f()) },
      onChange: (cb) => { takeCbs.add(cb); return () => void takeCbs.delete(cb) },
    },
    tools: {
      status: async () => ({ ytdlp: { ok: true, version: '2026.12.08', source: 'managed' }, ffmpeg: { ok: true, version: '7.1', source: 'bundled' } }),
      installYtdlp: async () => { await sleep(800); return { ytdlp: { ok: true, version: '2026.12.20', source: 'managed' }, ffmpeg: { ok: true, version: '7.1', source: 'bundled' } } },
      onProgress: () => () => {},
    },
    whisper: {
      status: whisperStatus,
      install: async (model) => {
        stopInstall = false
        for (let i = 0; i <= 20; i++) {
          if (stopInstall) throw new Error('Cancelled')
          whisperCbs.forEach((f) => f({ model, progress: i / 20 }))
          await sleep(150)
        }
        installed.add(model)
        settings = { ...settings, whisperModel: model }
        whisperCbs.forEach((f) => f({ model, done: true }))
        return whisperStatus()
      },
      cancelInstall: async () => { stopInstall = true; return whisperStatus() },
      remove: async (model) => { installed.delete(model); return whisperStatus() },
      onProgress: (cb) => { whisperCbs.add(cb); return () => void whisperCbs.delete(cb) },
      transcribe: async (mediaId, want, trackId) => {
        const j: Job = { id: `w${Date.now()}`, kind: 'transcribe', want, mediaId, title: items.find((i) => i.id === mediaId)!.title, stage: 'listening', progress: 0, createdAt: Date.now() }
        const put = (p: Partial<Job>) => { jobs = jobs.map((x) => (x.id === j.id ? { ...x, ...p } : x)); tell() }
        jobs = [j, ...jobs]
        tell()
        void (async () => {
          for (let i = 1; i <= 12; i++) { await sleep(250); put({ progress: i / 12 }) }
          const item = items.find((i) => i.id === mediaId)!
          if (want === 'words') change(mediaId, { subtitles: item.subtitles.map((s) => (s.id === trackId ? { ...s, timed: true } : s)) })
          else {
            const t = track(`w${Date.now()}`, 'ja', 'Japanese (Whisper)', 'whisper')
            cues.set(t.id, cues.get('ja')!)
            change(mediaId, { subtitles: [...item.subtitles, t], activeSubtitleId: t.id })
          }
          put({ stage: 'done' })
        })()
        return j
      },
      hear: async () => { await sleep(900); return q.get('heard') ?? '今日はいい電気ですね' },
    },
    voice: {
      status: voiceStatus,
      install: async () => {
        stopInstall = false
        for (let i = 0; i <= 20; i++) {
          if (stopInstall) throw new Error('Cancelled')
          voiceCbs.forEach((f) => f({ progress: i / 20 }))
          await sleep(100)
        }
        voiceHere = true
        voiceCbs.forEach((f) => f({ done: true }))
        return voiceStatus()
      },
      cancelInstall: async () => { stopInstall = true; return voiceStatus() },
      remove: async () => { voiceHere = false; return voiceStatus() },
      onProgress: (cb) => { voiceCbs.add(cb); return () => void voiceCbs.delete(cb) },
      read: async (text) => [{ text, phrases: [{ morae: ['キョ', 'オ', 'ワ'], accent: 1 }, { morae: ['イ', 'イ'], accent: 1 }, { morae: ['テ', 'ン', 'キ', 'デ', 'ス', 'ネ'], accent: 1 }] }],
      word: async () => (await fetch(WAV)).arrayBuffer(),
      sentence: async (text) => ({ wav: await (await fetch(WAV)).arrayBuffer(), cue: { id: 'v0', start: 0, end: 2, text } }),
      sayWord: async (w, style) => window.yokuyo.voice.say(w.word, style),
      say: async (text, style, accents, book) => {
        const item: MediaItem = { ...base, id: `say${Date.now()}`, title: text, kind: 'audio', source: { type: 'voice', text, style, accents: accents ?? [[1, 1, 1]], ...(book && { book: { id: book.id, title: book.title, place: book.place } }) }, subtitles: [track('ja', 'ja', 'Japanese', 'voice')], activeSubtitleId: 'ja', addedAt: Date.now() }
        items = [item, ...items]
        tell()
        return item
      },
    },
    asbplayer: {
      status: async () => ({ on: settings.asbplayer || q.has('asb'), connected: q.has('asb'), address: `ws://127.0.0.1:${settings.asbplayerPort}/ws`, follows: true, ...(q.has('taken') ? { error: 'Another program is already using port 8766.' } : {}) }),
      videos: async () => [{ id: 'a', title: '深夜の町歩き 第3話', active: true, subtitles: true }],
      lines: async () => (cues.get('ja') ?? []).map((c, i) => ({ key: c.id, text: c.text, start: c.start, end: c.end, translation: cues.get('en')?.[i]?.text, taken: i < 2 })),
      position: async () => ({ sec: (Date.now() / 1000) % 27, paused: false, revision: 1 }),
      take: async () => { await sleep(1500); return { mediaId: 'sample', at: 0 } },
      mined: async () => (cues.get('ja') ?? []).slice(0, 5).map((c) => ({ id: c.id, text: c.text, site: 'example.com' })),
      takeMined: async () => { await sleep(600); return { mediaId: 'sample', at: 0 } },
      onChange: () => () => {},
    },
    lessons: {
      answers: async () => lessonAnswers,
      save: async (a) => { const made = { ...a, at: Date.now() }; lessonAnswers.push(made); return made },
    },
    speakers: {
      list: async () => speakers,
      add: async (name, mediaIds) => putSpeaker({ id: `p${Date.now()}`, name, mediaIds, emulate: true, voices: {}, createdAt: Date.now() }),
      update: async (id, { voices, ...p }) => { const s = speakers.find((x) => x.id === id)!; return putSpeaker({ ...s, ...p, voices: { ...s.voices, ...voices } }) },
      remove: async (id) => { speakers = speakers.filter((s) => s.id !== id); speakerCbs.forEach((f) => f(speakers)) },
      onChange: (cb) => { speakerCbs.add(cb); return () => speakerCbs.delete(cb) },
    },
    dictionaries: {
      list: async () => dictionaries,
      add: async () => { const d: Dictionary = { id: `d${Date.now()}`, title: `見本辞典 ${dictionaries.length}`, enabled: true, entries: 1200, pitches: 0, bytes: 2e6 }; putDicts([d, ...dictionaries]); return { added: [d], failed: [] } },
      cancelAdd: async () => {},
      enable: async (id, enabled) => putDicts(dictionaries.map((d) => (d.id === id ? { ...d, enabled } : d))),
      move: async (id, by) => { const at = dictionaries.findIndex((d) => d.id === id), rest = dictionaries.filter((d) => d.id !== id); rest.splice(at + by, 0, dictionaries[at]); return putDicts(rest) },
      remove: async (id) => putDicts(dictionaries.filter((d) => d.id !== id)),
      lookup: async (words, kana) => dictionaries.filter((d) => !d.builtIn && d.enabled).map((d) => (d.pitches ? { id: d.id, title: d.title, entries: [], accents: [0] } : { id: d.id, title: d.title, accents: [], entries: [{ term: words[0], reading: kana, tags: [], defs: [['ことばの意味を日本語で説明する、見本の文です。\n「この語の使い方を示す例文」']] }] })),
      search: async () => [],
      known: async () => [],
      define: async () => {},
      glosses: async (list) => list.map((w) => (dictionaries.find((d) => d.enabled)?.builtIn ? w.meaning ?? '' : 'ことばの意味を日本語で説明する、見本の文です。')),
      onChange: (cb) => { dictCbs.add(cb); return () => void dictCbs.delete(cb) },
      onProgress: () => () => {},
    },
    playlist: { list: async () => playlist, save: async (lines) => (playlist = lines) },
    wordTries: { list: async () => tries, save: async (t) => { const made = { ...t, at: Date.now() }; tries.push(made); return made } },
    books: {
      list: async () => { await novel; return books }, read: async () => [], decode: async () => '', forget: async () => {},
      save: async (b) => { const { chapters, ...rest } = b; const made: Book = { ...rest, id: `b${Date.now()}`, addedAt: Date.now(), progress: 0, marks: [], chars: chapters.map(chapterChars) }; bookText.set(made.id, chapters); books = [made, ...books]; tellBooks(); return made },
      chapter: async (id, i) => (await textOf(id))[i],
      update: async (id, patch) => { books = books.map((b) => (b.id === id ? { ...b, ...patch } : b)); tellBooks(); return books.find((b) => b.id === id)! },
      remove: async (id) => { books = books.filter((b) => b.id !== id); tellBooks() },
      search: async (id, text) => (await textOf(id)).flatMap((c, chapter) => c.blocks.flatMap((b, block) => { const t = blockText(b); const at = t.indexOf(text); return at < 0 ? [] : [{ place: { chapter, block, at }, before: t.slice(Math.max(0, at - 12), at), hit: text, after: t.slice(at + text.length, at + text.length + 20) }] })),
      words: async (id) => bookWords.get(id) ?? null, saveWords: async (id, w) => void bookWords.set(id, w),
      onChange: (cb) => { bookCbs.add(cb); return () => void bookCbs.delete(cb) },
    },
    pictures: {
      list: async () => [], save: async (word, kana) => ({ word, kana, file: '' }), remove: async () => {}, restore: async () => {}, clipboard: async () => null, fetch: async () => { throw new Error('Only in the app') },
      search: async () => [], auto: async () => null, notThis: async () => {}, openWeb: async () => {}, placeWeb: async () => {}, goWeb: async () => {}, backWeb: async () => {}, closeWeb: async () => {}, onChange: () => () => {}, onWeb: () => () => {},
    },
    recordings: { find: async () => null },
    review: {
      log: async () => reviewLog,
      save: async (e) => { const made = { ...e, at: Date.now() }; reviewLog.push(made); return made },
    },
    looped: {
      log: async () => loopedLog,
      save: async (e) => { const made = { ...e, at: Date.now() }; loopedLog.push(made); return made },
    },
    anki: {
      ping: async () => ({ ok: true }), decks: async () => ['日本語', 'Default'], noteTypes: async () => ['Kiku', 'Basic'],
      fields: async () => ['Expression', 'Sentence', 'SentenceFurigana', 'SentenceAudio', 'Picture', 'MiscInfo'],
      suggestFields: async () => ({ Sentence: '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}', SentenceFurigana: '{sentence-furigana-bold}', SentenceAudio: '{sentence-audio}', Picture: '{screenshot}', MiscInfo: '{source}' }),
      send: async (r) => { await sleep(300); return { noteId: 1, status: 'added', title: r.word?.word ?? r.sentence, undo: '1' } },
      preview: async () => { await sleep(300); return { audio: WAV } }, about: async (w) => ({ meanings: [{ id: 'jmdict', title: 'JMdict', text: w.meaning ?? '' }] }), stills: async (_, t) => t.map(() => undefined), undo: async () => {}, check: async () => [], onChange: () => () => {},
      setUp: async () => ({ deck: 'Yokuyo', noteType: 'Yokuyo', fields: {} }),
      waiting: async () => (q.has('waiting') ? [{ id: '1', title: '雨', sentence: '雨が降る', at: now - 9e5 }, { id: '2', title: '飴', sentence: '飴をなめる', at: now - 9e6, problem: 'This card is in Anki already.', duplicate: true }] : []), sendWaiting: async () => {}, dropWaiting: async () => {},
      show: async () => {}, find: async (words) => (words.includes('傘') ? 1 : null), findAll: async (words) => words.filter((w) => w === '傘'),
    },
    known: {
      words: async () => ({ own: { ...ownKnown }, asb: { 雨: 5 }, asbBase: { 降る: 2 }, anki: { 今日: 4 }, parents: { ...parents } }), status: async () => ({ own: 0, asb: { words: 10412, at: now - DAY }, anki: { words: 3120, at: now - 6e4, fields: [['Kiku', 'Expression']] }, busy: false }),
      mark: async (word, level) => { if (level === null) delete ownKnown[word]; else ownKnown[word] = level; knownCbs.forEach((f) => f({ status: { own: Object.keys(ownKnown).length, asb: null, anki: null, busy: false }, mark: { word, level } })) }, link: async (word, parent) => { if (parent === null) delete parents[word]; else parents[word] = parent; knownCbs.forEach((f) => f({ status: { own: Object.keys(ownKnown).length, asb: null, anki: null, busy: false }, link: { word, parent } })) }, importAsb: async () => ({ words: 10412, fresh: 10412 }), forgetAsb: async () => {}, readList: async () => ({ name: 'wordlists.zip', files: [{ name: 'known.csv', text: 'dictForm,secondary,hasCard\n"食べる","たべる",1\n"猫","ねこ",0' }, { name: 'learning.csv', text: 'dictForm,secondary,hasCard\n"飲む","のむ",1' }] }), addList: async (words) => ({ words: words.length, fresh: words.length }), undoList: async () => {}, forgetList: async () => {}, refreshAnki: async () => {}, onChange: (cb) => { knownCbs.add(cb); return () => void knownCbs.delete(cb) },
    },
    jellyfin: {
      status: async () => jelly, signIn: async () => (jelly = { signedIn: true, server: 'Home', url: 'http://home:8096', user: 'me', locked: true }),
      quickStart: async () => ({ code: '123456' }), quickWait: async () => { await sleep(3000); return (jelly = { signedIn: true, server: 'Home', url: 'http://home:8096', user: 'me', locked: false }) }, quickStop: async () => {},
      signOut: async () => (jelly = { signedIn: false }),
      home: async () => ({ libraries: [{ id: 'a', title: 'Anime', about: '', kind: 'folder', wide: true }], resume: [{ id: 'b', title: 'しろくまカフェ', about: 'S01E02, 24 min', kind: 'media', wide: true, progress: 0.4 }], next: [] }),
      browse: async ({ start = 0 }) => ({ title: 'Anime', total: 80, start, entries: Array.from({ length: 40 }, (_, i) => ({ id: `s${start + i}`, title: `作品 ${start + i + 1}`, about: '2019', kind: 'media' as const, wide: false, watched: i % 7 === 0 })) }),
      open: async () => items[0], prepare: async () => jobs[0], report: async () => {}, sound: async () => new ArrayBuffer(0), onChange: () => () => {},
    },
    jimaku: {
      status: async () => ({ ready: !q.has('nokey'), locked: true }), setKey: async () => ({ ready: true, locked: true }), forgetKey: async () => ({ ready: false }),
      find: async () => { await sleep(300); return { guess: { query: 'しろくまカフェ', episode: 2 }, entries: [{ id: 1, name: 'しろくまカフェ', romaji: 'Shirokuma Cafe', english: 'Polar Bear Cafe', anime: true, movie: false }], sure: 1 } },
      files: async () => { await sleep(300); return { files: [{ name: 'しろくまカフェ.S01E02.ja.srt', size: 32000, changed: now, kind: 'subtitle', fits: true }, { name: 'Shirokuma Cafe 01-50.zip', size: 2e6, changed: now, kind: 'zip', fits: false }], fitting: 1 } },
      add: async () => ({ item: items[0], trackId: 'ja', name: 'しろくまカフェ.S01E02.ja.srt', lang: 'ja' }), auto: async () => null, onChange: () => () => {},
    },
    updates: (() => {
      const cbs = new Set<(s: UpdateStatus) => void>()
      const put = (p: Partial<UpdateStatus>) => { news = { ...news, ...p }; cbs.forEach((f) => f(news)); return news }
      let news: UpdateStatus = {
        current: '1.17.0', checkedAt: now - 2 * 3600_000, skipped: false, canInstall: q.get('update') !== 'page', size: 218_553_090, stage: q.get('update') === 'ready' ? 'ready' : undefined,
        news: q.has('update') ? [{ version: '1.18.0', at: now - DAY, notes: '## New since 1.17.0\n\n### An example\n\n- **The notes of the release** stand here, as they are on GitHub.\n- With several new versions, all of them are listed.\n\n### Fixed\n\n- A second example, with `code` and a [link](https://github.com/NovaKing001/yokuyo).' }] : [],
      }
      return {
        status: async () => news, check: async () => { await sleep(600); return put({ checkedAt: Date.now() }) }, skip: async () => put({ skipped: true }),
        install: async () => { for (let i = 0; i < 20; i++) { put({ stage: 'downloading', progress: i / 20 }); await sleep(200) } return put({ stage: 'ready' }) },
        cancel: async () => {}, restart: async () => location.reload(), onChange: (cb) => { cbs.add(cb); return () => void cbs.delete(cb) },
      }
    })(),
    about: async () => ({ version: '0.0.0', system: 'Browser', kernel: 'none' }),
    openExternal: async (u) => void open(u, '_blank', 'noopener'),
  }
}
