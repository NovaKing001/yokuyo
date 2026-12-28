/**
 * The contract between the three parts of the app:
 *   src/main + src/preload  media, downloads, files, Anki   (exposed as window.yokuyo : YokuyoApi)
 *   src/engine              pitch, Japanese text, scoring    (imported from '@engine' : EngineApi)
 *   src/renderer            interface
 * Times are SECONDS on the media clock unless a name ends in Ms.
 */

import type { OnsetTarget, OnsetVerdict } from '../engine/core/onset'
import type { ThemeChoice } from './themes'

// ───────────── Library ─────────────
export type MediaKind = 'video' | 'audio'
export type MediaSource =
  | { type: 'youtube'; url: string; videoId: string; channel?: string }
  | { type: 'local'; path: string }
  | { type: 'sample' }
  /** said by the synthetic voice; accents: where the pitch falls in each accent phrase of each sentence */
  | { type: 'voice'; text: string; style: number; accents: number[][] }

export type SubtitleOrigin = 'youtube' | 'youtube-auto' | 'local' | 'whisper' | 'generated' | 'sample' | 'voice'
export interface SubtitleTrack {
  id: string
  label: string
  /** BCP-47-ish, 'ja', 'en', 'und' */
  lang: string
  origin: SubtitleOrigin
  /** user nudge, added to every cue */
  offsetMs: number
  /** Whisper has timed the words of these lines */
  timed?: boolean
  /** its lines are still to be cut into natural phrases, which needs the engine */
  toPhrase?: boolean
}
/** One mora as the synthetic voice said it, in katakana. */
export interface SaidMora { kana: string; high: boolean; dropAfter?: boolean }
export interface CueWord { text: string; start: number; end: number }
export interface Cue {
  id: string
  start: number
  end: number
  /** plain text, tags and speaker labels stripped, may contain \n */
  text: string
  /** word timings when the source has them (YouTube automatic captions, ASS \k) or Whisper heard them */
  words?: CueWord[]
  /** how the synthetic voice read this line; goes before the dictionary */
  said?: SaidMora[]
}

export interface MediaItem {
  id: string
  title: string
  kind: MediaKind
  source: MediaSource
  durationSec: number
  /** media:// URLs, usable in <video>, <img> and fetch(); mediaUrl and analysisUrl support Range */
  mediaUrl: string
  /** 16 kHz mono 16-bit PCM WAV with a canonical 44-byte header */
  analysisUrl: string
  thumbUrl?: string
  addedAt: number
  lastOpenedAt?: number
  lastPositionSec?: number
  subtitles: SubtitleTrack[]
  /** track to practise with */
  activeSubtitleId?: string
  /** optional second track shown as translation */
  translationSubtitleId?: string
  bestScore?: number
  takeCount: number
  /** the local original can't be found (moved, deleted or its drive isn't mounted) */
  missing?: boolean
}
export type MediaPatch = Partial<Pick<MediaItem,
  'title' | 'lastOpenedAt' | 'lastPositionSec' | 'activeSubtitleId' | 'translationSubtitleId'>>

export interface FolderEntry {
  path: string
  name: string
  kind: MediaKind
  sizeBytes: number
  /** sidecar subtitle files with a matching basename (name.srt, name.ja.srt …) */
  sidecarSubtitles: string[]
  /** set when already in the library */
  mediaId?: string
}

// ───────────── Jobs (download / import) ─────────────
export interface RemoteSubtitle { lang: string; label: string; auto: boolean }
export interface ProbeResult {
  url: string
  videoId: string
  title: string
  channel?: string
  durationSec: number
  thumbnail?: string
  /** heights on offer, descending, e.g. [1080,720,480] */
  heights: number[]
  subtitles: RemoteSubtitle[]
  playlist?: { title: string; entries: { url: string; title: string; durationSec?: number }[] }
}
export interface DownloadRequest {
  url: string
  title?: string
  kind: MediaKind
  /** max height for video, default 720 */
  maxHeight?: number
  /** subtitle languages to fetch; empty = none */
  subtitles: { lang: string; auto: boolean }[]
  /** let Whisper write Japanese subtitles as soon as the download is done; it fetches its model first if there is none */
  transcribe?: boolean
}
export type JobStage = 'queued' | 'installing-tools' | 'downloading' | 'preparing' | 'listening' | 'done' | 'error' | 'cancelled'
export interface Job {
  id: string
  kind: 'download' | 'import' | 'transcribe'
  title: string
  stage: JobStage
  /** 0..1 within the stage, undefined = indeterminate */
  progress?: number
  speed?: string
  eta?: string
  /** plain-language and actionable */
  error?: string
  /** technical tail for a "details" disclosure */
  errorDetail?: string
  /** set once the item exists; a 'transcribe' job has it from the start */
  mediaId?: string
  /** what a 'transcribe' job is for */
  want?: TranscribeWant
  createdAt: number
}

// ───────────── Tools ─────────────
export interface ToolStatus {
  ytdlp: { ok: boolean; version?: string; path?: string; source?: 'managed' | 'system' | 'custom' }
  ffmpeg: { ok: boolean; version?: string; path?: string; source?: 'bundled' | 'system' | 'custom' }
}

// ───────────── Whisper ─────────────
export type WhisperModelId = 'small' | 'turbo' | 'medium'
/** Whisper on the graphics card: in use, switched off in Settings, not there, or there but failing since the app started */
export interface WhisperGpu { state: 'on' | 'off' | 'none' | 'failed'; name?: string }
/** new subtitles, or word times for the lines of a track that has none */
export type TranscribeWant = 'subtitles' | 'words'
export interface WhisperStatus {
  /** the program can be started */
  ok: boolean
  /** the program is the user's own choice */
  custom: boolean
  /** partBytes: what an unfinished download left behind */
  models: { id: WhisperModelId; installed: boolean; sizeBytes: number; partBytes: number }[]
  /** what the program works on; undefined while the program can't be started */
  gpu?: WhisperGpu
  /** the model in use; undefined when none is installed */
  active?: WhisperModelId
  downloading?: WhisperModelId
}

// ───────────── The synthetic voice ─────────────
export interface VoiceStatus {
  /** the program that runs the voice is part of this build */
  ok: boolean
  installed: boolean
  /** of the whole download, and how much of it an unfinished one left behind */
  sizeBytes: number
  partBytes: number
  downloading: boolean
}
/** accent: the pitch falls after this many morae; all of them means that it stays up */
export interface VoicePhrase { morae: string[]; accent: number; pause?: boolean }
/** A single word to say, with が after it or without. The accent is that of the dictionary: 0 never falls. */
export interface VoiceWord { word: string; kana: string; accent: number; particle: boolean }
export interface VoiceSentence { text: string; phrases: VoicePhrase[] }

// ───────────── Lessons ─────────────
/** One answer in a listening lesson. */
export interface LessonAnswer { lesson: string; clip: string; right: boolean; at: number }

// ───────────── Speakers ─────────────
/** What one recording says about the voice in it. */
export interface VoiceProfile {
  /** middle of the voice */
  hz: number
  /** semitones between its low and its high parts */
  range: number
  /** kana per second while speaking; absent without Japanese subtitles */
  pace?: number
  /** seconds of voice this is based on */
  voiced: number
}
/** Someone whose voice the learner copies, a "language parent", and the media they speak in. */
export interface Speaker {
  id: string
  name: string
  mediaIds: string[]
  /** whether their voice is emulated when one of their media is practised */
  emulate: boolean
  /** by media id, for media that have been opened */
  voices: Record<string, VoiceProfile>
  createdAt: number
}
export type SpeakerPatch = Partial<Pick<Speaker, 'name' | 'mediaIds' | 'emulate' | 'voices'>>

// ───────────── Settings ─────────────
export type PracticeMode = 'shadow' | 'karaoke' | 'loop'
export type LoopUntil = 'times' | 'minutes' | 'stopped'
export type EmulateHeight = 'auto' | 'exact'
export interface AnkiSettings {
  enabled: boolean
  url: string
  deck: string
  noteType: string
  /** note field name -> what to put in it */
  fieldMap: Record<string, AnkiFieldSource>
  tags: string[]
}
export type AnkiFieldSource = 'none' | 'sentence' | 'sentenceFurigana' | 'sentenceAudio' | 'picture' | 'translation' | 'source'
export interface Settings {
  theme: ThemeChoice
  micDeviceId?: string
  /** input latency subtracted from takes, from calibration */
  latencyMs: number
  /** 0..1 how forgiving the grade is: 0 relaxed, 0.5 normal, 1 strict */
  strictness: number
  /** compare absolute notes (octave-folded) instead of speaker-relative intonation */
  songMode: boolean
  /** also compare the height, range and pace of the voice with the speaker's. For media of a followed speaker,
   *  the speaker's own `emulate` counts instead */
  emulate: boolean
  /** auto: an octave lower or higher when the speaker's voice is far from the learner's; exact: always their real height */
  emulateHeight: EmulateHeight
  mode: PracticeMode
  /** practise by ear: a line's text stays hidden until it has been said */
  hideText: boolean
  playbackRate: number
  /** loudness of the original everywhere, 0..1 */
  volume: number
  muted: boolean
  /** volume of the original while you speak, as a share of `volume`, 0..1 */
  guideVolume: number
  /** shadow mode: the original also plays, at guideVolume, while the learner is being recorded */
  backing: boolean
  /** draw the learner's pitch whenever the original plays, without recording or grading anything */
  livePitch: boolean
  /** loop mode: when it stops by itself */
  loopUntil: LoopUntil
  loopTimes: number
  loopMinutes: number
  /** loop mode: seconds of silence between two rounds */
  loopPause: number
  /** loop mode: the original gets quieter from round to round, until the learner is on their own */
  loopFade: boolean
  /** loop mode: start slower, and speed up to playbackRate as the learner matches the line */
  loopRamp: boolean
  /** loop mode: afterwards, offer to loop the words whose kana were missed most */
  loopWeak: boolean
  /** loop mode: record the line before the first and after the last round, and compare the two */
  loopCheck: boolean
  repeatOriginal: number
  /** shadow mode: count down between the original and the recording */
  countdown: boolean
  /** whole seconds, 1..10 */
  countdownSec: number
  autoAdvance: boolean
  /** karaoke and loop mode: light up each kana while you speak; in karaoke mode with a running score */
  liveFeedback: boolean
  metronome: boolean
  /** a beat on each kana as the original says it, or an even one */
  metronomeBeat: 'kana' | 'steady'
  /** false: the beat is only shown */
  metronomeSound: boolean
  /** 0..1 */
  metronomeVolume: number
  /** after your own voice, play it again with the original's pitch */
  correctPitch: boolean
  showFurigana: boolean
  showRomaji: boolean
  /** the line in phonetic script */
  showIpa: boolean
  showAccent: boolean
  showTranslation: boolean
  saveTakes: boolean
  libraryDir?: string
  ytdlpPath?: string
  ffmpegPath?: string
  /** e.g. 'firefox', lets yt-dlp use that browser's YouTube cookies; user opt-in */
  cookiesFromBrowser?: string
  whisperModel: WhisperModelId
  /** cut the lines Whisper writes into natural phrases */
  whisperPhrases: boolean
  /** let Whisper use the graphics card when there is one */
  whisperGpu: boolean
  /** a whisper-cli of the user's own */
  whisperPath?: string
  /** let Whisper say what it heard in each take; never changes the grade */
  checkWords: boolean
  /** which synthetic voice says typed sentences */
  voiceStyle: number
  dailyGoalLines: number
  onboarded: boolean
  anki: AnkiSettings
}

// ───────────── Pitch ─────────────
/** Uniform frames. hz = 0 where unvoiced. Stored on disk as base64 Float32/Uint8. */
export interface PitchTrack {
  version: number
  hopSec: number
  /** media time of frame 0 */
  startSec: number
  hz: Float32Array
  /** 0..1 */
  confidence: Float32Array
  /** RMS level, dBFS, about -90..0 */
  energyDb: Float32Array
}
export interface LivePitchFrame {
  /** seconds since the mic session's recording started (audio clock): the CENTRE of the 40 ms analysis window */
  t: number
  hz: number
  confidence: number
  rmsDb: number
  /** the pitch the frames just before this one turned out to have, oldest first; they were sent with hz 0 */
  before?: number[]
  /** the same moment on the page's clock (performance.now() in seconds), also while nothing is being recorded */
  at?: number
}

// ───────────── Japanese text ─────────────
export interface Mora {
  /** hiragana/katakana as displayed, e.g. 'きょ', 'っ', 'ー' */
  kana: string
  tokenIndex: number
  /** dictionary pitch level; undefined when unknown */
  high?: boolean
  /** true if pitch drops right after this mora according to the dictionary */
  dropAfter?: boolean
}
export interface FuriganaPart { text: string; ruby?: string }
export interface TextToken {
  surface: string
  /** hiragana reading, '' for punctuation */
  reading: string
  furigana: FuriganaPart[]
  pos: string
  dictionaryForm?: string
  /** downstep position (0 = heiban) of the word */
  accent?: number
  moraStart: number
  moraCount: number
}
export interface LineText { text: string; tokens: TextToken[]; morae: Mora[] }
/** Neighbouring words of a line, as token indexes, both included. */
export interface WordRange { from: number; to: number }

// ───────────── The dictionary ─────────────
export interface DictWord {
  word: string
  /** as it is written in kana, katakana for katakana words */
  kana: string
  morae: string[]
  /** where the pitch falls, 0 = never; the commonest first, then others that are right too */
  accents: number[]
  /** in English, shortened */
  meaning?: string
  /** noun, verb, adjective, or other */
  kind?: 'n' | 'v' | 'a' | 'o'
  common?: boolean
  /** other spellings */
  also?: string[]
}
/** text: kanji, kana, romaji or English; empty for the commonest words */
export interface WordQuery { text: string; pattern?: 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka'; limit?: number }
export interface WordEntry {
  word: DictWord
  /** other words with the same kana */
  others: DictWord[]
  /** false when the word was only heard as kana, and words with other accents sound the same */
  sure: boolean
}

/** A dictionary the learner has added, or (builtIn) the English meanings that come with the app. In the order they are shown. */
export interface Dictionary {
  id: string
  title: string
  enabled: boolean
  builtIn?: boolean
  /** definitions in it */
  entries: number
  /** pitch accents in it */
  pitches: number
  bytes: number
  revision?: string
  author?: string
  about?: string
  attribution?: string
}
export interface AddedDictionaries { added: Dictionary[]; failed: { name: string; error: string }[] }
export type DefTag = 'span' | 'div' | 'ol' | 'ul' | 'li' | 'ruby' | 'rt' | 'rp' | 'table' | 'thead' | 'tbody' | 'tfoot' | 'tr' | 'td' | 'th' | 'details' | 'summary' | 'br' | 'a' | 'img'
/** A definition from an added dictionary, rebuilt from harmless parts by src/main/dictionaries/content.ts */
export type DefNode = string | DefElement
export interface DefElement {
  tag: DefTag
  content?: DefNode[]
  lang?: string
  style?: Record<string, string>
  colSpan?: number
  rowSpan?: number
  /** a web page */
  href?: string
  /** another word */
  look?: string
  /** sizes in pixels, or in em; mono: only its shape counts, and it takes the colour of the text */
  image?: { path: string; width?: number; height?: number; em?: boolean; mono?: boolean; alt: string }
}
export interface OwnEntry { term: string; reading: string; tags: { name: string; note?: string }[]; defs: DefNode[][] }
/** What one added dictionary says about a word. */
export interface OwnFound { id: string; title: string; entries: OwnEntry[]; /** where the pitch falls, 0 = never */ accents: number[] }
/** A word that an added dictionary has; kana is '' when it doesn't say how it is read. */
export interface OwnWord { word: string; kana: string }
/** words: every spelling; meaning: the English one that comes with the app */
export interface GlossQuery { words: string[]; kana: string; meaning?: string }

export interface MoraTiming { start: number; end: number }

// ───────────── Scoring ─────────────
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'
export type MoraVerdict = 'great' | 'ok' | 'high' | 'low' | 'early' | 'late' | 'missed' | 'unscored'
export interface MoraResult {
  index: number
  /** 0..100, undefined when unscored (devoiced, no reference pitch) */
  score?: number
  /** yours minus original, semitones, after voice-range normalisation */
  deltaSt?: number
  /** whose voice has no pitch in this kana, when it was judged by its sound instead */
  noPitch?: 'original' | 'yours'
  /** your height in semitones on the original's scale, where the original has no pitch to compare with */
  ownSt?: number
  /** yours minus original, seconds */
  deltaSec?: number
  /** where this kana really sits in the recording, seconds from its first sample; absent when not heard */
  takeStart?: number
  takeEnd?: number
  verdict: MoraVerdict
}
export interface CurvePoint { t: number; st: number | null }
export interface FeedbackNote {
  severity: 'good' | 'tip' | 'fix'
  /** one plain sentence to the learner */
  text: string
  moraIndexes?: number[]
}
/** How close a voice as a whole is to the speaker's; only worked out while emulating them. */
export interface VoiceMatch {
  /** 0..100 */
  score: number
  /** yours minus theirs in semitones, after `shift` */
  height: number
  /** octaves the learner may stay away from the speaker, in semitones: -12 is an octave below */
  shift: number
  /** how widely your voice moves compared with theirs, 1 = the same; absent when the original hardly moves here */
  range?: number
  /** your speed compared with theirs, 1 = the same, above 1 = faster */
  pace: number
}
export interface TakeResult {
  total: number
  grade: Grade
  parts: { melody: number; rhythm: number; sound: number }
  /** both curves on the ORIGINAL line's clock (t = seconds from line start),
   *  semitones relative to each speaker's own centre */
  original: CurvePoint[]
  yours: CurvePoint[]
  /** the learner's curve after time alignment, same axes */
  yoursAligned: CurvePoint[]
  morae: MoraResult[]
  /** set while emulating the speaker; `targetHz` is the middle of their voice in this line, after the shift */
  voice?: VoiceMatch & { targetHz: number }
  notes: FeedbackNote[]
  /** set when there was nothing to grade */
  problem?: 'too-quiet' | 'no-voice' | 'no-reference' | 'clipped' | 'only-original'
}

export interface SavedMora {
  kana: string
  score?: number
  deltaSt?: number
  /** see MoraResult */
  ownSt?: number
  /** the original's height, on the scale of deltaSt; this and the lengths are absent in takes from before 1.5 */
  refSt?: number
  /** seconds this kana lasted, and how long it should have at the speed of the take */
  len?: number
  refLen?: number
}
/** What tells the two words of a sound pair apart: a long vowel, a small っ or an ん. */
export type PairKind = 'long' | 'stop' | 'n'
export interface PairMeasure {
  x: number[]
  /** seconds of each kana, laid out as either word */
  short: number[]
  long: number[]
  /** which kana of the long word the short one doesn't have */
  at: number
}
export type PairVerdict = 'short' | 'long' | 'between'
/** Where a word that was put into the review by hand is said. */
export interface SavedPlace {
  mediaId: string
  cueId: string
  /** the whole line */
  cueText: string
  cueStart: number
  cueEnd: number
  /** the word in it, counted in tokens */
  range: WordRange
}
/** One answer of the daily review, or a word that was put into it or taken out of it. */
export interface ReviewEntry {
  /** surface and reading of the word */
  card: string
  /** 0..100, the first try of the day */
  score?: number
  drop?: true
  add?: SavedPlace
  at: number
}
export interface TakeMeta {
  id: string
  mediaId: string
  cueId: string
  cueText: string
  cueStart: number
  cueEnd: number
  mode: Exclude<PracticeMode, 'loop'>
  total: number
  grade: Grade
  parts: TakeResult['parts']
  /** semitone deltas by kana, for the weak-spots view */
  morae: SavedMora[]
  /** how far the voice moved in this take and in the original, in semitones; absent in takes from before 1.5 */
  span?: { yours: number; original: number }
  /** set when the speaker's voice was being emulated; `total` then counts it too */
  voice?: VoiceMatch
  createdAt: number
  /** set when only some words of the line were practised: the first and last token, counted in the whole line.
   *  cueId stays the line's id; cueText, cueStart, cueEnd and morae describe just those words */
  part?: WordRange
  /** playbackRate of the original during this take; absent in takes from before 1.2 */
  rate?: number
  /** seconds into the recording where the line starts; absent in takes from before 1.2 */
  offset?: number
  /** media:// URL when the recording was kept */
  audioUrl?: string
}

// ───────────── window.yokuyo ─────────────
export interface YokuyoApi {
  platform: string
  /** real path for a File dropped on the window */
  pathForFile(file: File): string
  settings: { get(): Promise<Settings>; set(patch: Partial<Settings>): Promise<Settings> }
  dialogs: {
    pickMedia(): Promise<string[]>
    pickSubtitles(): Promise<string[]>
    pickFolder(): Promise<string | null>
    pickExecutable(): Promise<string | null>
  }
  library: {
    list(): Promise<MediaItem[]>
    get(id: string): Promise<MediaItem | null>
    update(id: string, patch: MediaPatch): Promise<MediaItem>
    /** deletes app-owned files; never a local original */
    remove(id: string): Promise<void>
    scanFolder(dir: string): Promise<FolderEntry[]>
    /** queues one import job per path; sidecar subtitles are picked up automatically */
    importLocal(paths: string[]): Promise<Job[]>
    showInFolder(id: string): Promise<void>
    /** asks where the file of an item is now; null when nothing was chosen */
    findAgain(id: string): Promise<MediaItem | null>
    onChange(cb: (items: MediaItem[]) => void): () => void
  }
  youtube: {
    probe(url: string): Promise<ProbeResult>
    download(req: DownloadRequest): Promise<Job>
    /** adds subtitle tracks to an item downloaded earlier */
    fetchSubtitles(mediaId: string, subs: { lang: string; auto: boolean }[]): Promise<MediaItem>
  }
  jobs: {
    list(): Promise<Job[]>
    cancel(id: string): Promise<void>
    retry(id: string): Promise<Job>
    dismiss(id: string): Promise<void>
    onChange(cb: (jobs: Job[]) => void): () => void
  }
  subtitles: {
    /** cues sorted, with offset applied, overlapping duplicates merged */
    cues(mediaId: string, trackId: string): Promise<Cue[]>
    addFiles(mediaId: string, paths: string[]): Promise<MediaItem>
    /** stores phrases found by the engine or edited by the user */
    saveCues(mediaId: string, label: string, lang: string, cues: Cue[], replaceTrackId?: string): Promise<{ item: MediaItem; trackId: string }>
    setOffset(mediaId: string, trackId: string, offsetMs: number): Promise<MediaItem>
    remove(mediaId: string, trackId: string): Promise<MediaItem>
    /** takes back a remove; possible until the app is closed */
    restore(mediaId: string, trackId: string): Promise<MediaItem>
  }
  analysis: {
    load(mediaId: string): Promise<unknown | null>
    save(mediaId: string, data: unknown): Promise<void>
  }
  takes: {
    /** wav: 16-bit PCM file bytes; ignored when settings.saveTakes is false */
    save(meta: Omit<TakeMeta, 'id' | 'audioUrl' | 'createdAt'>, wav: ArrayBuffer | null): Promise<TakeMeta>
    /** newest first */
    list(filter?: { mediaId?: string; since?: number }): Promise<TakeMeta[]>
    remove(id: string): Promise<void>
    onChange(cb: () => void): () => void
  }
  tools: {
    status(): Promise<ToolStatus>
    /** installs or updates the managed yt-dlp */
    installYtdlp(): Promise<ToolStatus>
    onProgress(cb: (p: { tool: 'yt-dlp'; progress?: number }) => void): () => void
  }
  whisper: {
    status(): Promise<WhisperStatus>
    /** downloads a model and makes it the one in use; goes on where an earlier try stopped */
    install(model: WhisperModelId): Promise<WhisperStatus>
    cancelInstall(): Promise<WhisperStatus>
    remove(model: WhisperModelId): Promise<WhisperStatus>
    onProgress(cb: (p: { model: WhisperModelId; progress?: number; done?: boolean }) => void): () => void
    /** 'words' needs the track whose lines are to be timed */
    transcribe(mediaId: string, want: TranscribeWant, trackId?: string): Promise<Job>
    /** what is said in a take (WAV file bytes); '' when nothing is */
    hear(wav: ArrayBuffer): Promise<string>
  }
  voice: {
    status(): Promise<VoiceStatus>
    /** goes on where an earlier try stopped */
    install(): Promise<VoiceStatus>
    cancelInstall(): Promise<VoiceStatus>
    remove(): Promise<VoiceStatus>
    onProgress(cb: (p: { progress?: number; done?: boolean }) => void): () => void
    /** how the voice would read a text, sentence by sentence */
    read(text: string, style: number): Promise<VoiceSentence[]>
    /** says it and puts it in the library; the same sentence again gives the same item. Without accents the voice decides */
    say(text: string, style: number, accents?: number[][]): Promise<MediaItem>
    /** just the sound of a word, as WAV file bytes */
    word(word: VoiceWord, style: number): Promise<ArrayBuffer>
    /** a word for the library, so that it can be practised */
    sayWord(word: VoiceWord, style: number): Promise<MediaItem>
  }
  lessons: {
    answers(): Promise<LessonAnswer[]>
    save(answer: Omit<LessonAnswer, 'at'>): Promise<LessonAnswer>
  }
  speakers: {
    list(): Promise<Speaker[]>
    /** a medium belongs to one speaker, so adding it here takes it from any other */
    add(name: string, mediaIds: string[]): Promise<Speaker>
    /** `voices` is merged, everything else replaced */
    update(id: string, patch: SpeakerPatch): Promise<Speaker>
    remove(id: string): Promise<void>
    onChange(cb: (speakers: Speaker[]) => void): () => void
  }
  dictionaries: {
    list(): Promise<Dictionary[]>
    /** Yomitan or Yomichan .zip files; without paths the learner is asked for them. null when nothing was chosen */
    add(paths?: string[]): Promise<AddedDictionaries | null>
    cancelAdd(): Promise<void>
    enable(id: string, enabled: boolean): Promise<Dictionary[]>
    /** by: places up (negative) or down */
    move(id: string, by: number): Promise<Dictionary[]>
    remove(id: string): Promise<Dictionary[]>
    lookup(words: string[], kana: string): Promise<OwnFound[]>
    /** words that begin with this */
    search(text: string, limit?: number): Promise<OwnWord[]>
    /** the start of each meaning, from the first dictionary that has the word */
    glosses(words: GlossQuery[]): Promise<string[]>
    onChange(cb: (all: Dictionary[]) => void): () => void
    /** without a name when nothing is being added any more */
    onProgress(cb: (p: { name?: string; progress?: number }) => void): () => void
  }
  review: {
    log(): Promise<ReviewEntry[]>
    save(entry: Omit<ReviewEntry, 'at'>): Promise<ReviewEntry>
  }
  anki: {
    ping(): Promise<{ ok: boolean; error?: string }>
    decks(): Promise<string[]>
    noteTypes(): Promise<string[]>
    fields(noteType: string): Promise<string[]>
    /** a sensible field map guessed from field names (knows Kiku, Lapis and similar) */
    guessFieldMap(noteType: string): Promise<Record<string, AnkiFieldSource>>
    /** clips the line's audio and a video frame with ffmpeg.
     *  'update-last' fills the most recently added card, for cards just mined with Yomitan */
    send(req: { mode: 'new' | 'update-last'; mediaId: string; start: number; end: number; sentence: string; sentenceFurigana?: string; translation?: string }): Promise<{ noteId: number }>
  }
  openExternal(url: string): Promise<void>
}

/** The melody of one word, see engine/core/accent.ts. */
export interface SpokenMelody {
  /** semitones around the middle of the word, four for each kana */
  heights: number[]
  /** false when the sounds are those of another word */
  fits: boolean
}

// ───────────── '@engine' ─────────────
export interface AnalyzeOptions {
  durationSec: number
  /** analyse outwards from here first */
  priorityTime?: number
  onProgress?: (p: { fraction: number; partial: PitchTrack }) => void
  signal?: AbortSignal
}
export interface Recording { samples: Float32Array; sampleRate: number; durationSec: number; peak: number }
export interface MicSession {
  /** what the browser really opened */
  label: string
  /** starts collecting; resolves once the first audio block arrives, with the seconds kept from before the call (0 unless `early`).
   *  t=0 of live frames is the first sample that was kept */
  startRecording(o?: {
    /** also keep what was being said just before, when the speaker has already begun */
    early?: boolean
    /** frequencies of beeps the app itself has just played, in Hz */
    beeps?: number[]
  }): Promise<number>
  stopRecording(): Promise<Recording>
  /** seconds on the recording clock right now (the clock of LivePitchFrame.t), -1 when not recording.
   *  Steadier than timing startRecording() yourself, whose promise can resolve tens of ms late */
  recordingTime?(): number
  /** the newest quarter of a second or less of sound, 16 kHz */
  latest?(): Float32Array
  /** true once it was closed or unplugged: no more sound will come */
  ended?(): boolean
  /** live frames flow the whole time the session is open, also between recordings (t is then -1) */
  onFrame(cb: (f: LivePitchFrame) => void): () => void
  close(): Promise<void>
}
export interface ScoreInput {
  reference: PitchTrack
  /** the line on the media clock */
  start: number
  end: number
  take: Recording
  /** seconds into the take where the line's start falls (karaoke: known; shadow: undefined = find it) */
  takeOffset?: number
  /** the same place when the original was playing softly during a take that is graded on its own: only to notice
   *  a recording that holds nothing but the original */
  playedAt?: number
  /** playbackRate during a karaoke take, so its clock can be stretched back; default 1 */
  rate?: number
  line?: LineText
  words?: CueWord[]
  /** 16 kHz mono samples of the original line, for the 'sound' part; optional */
  referenceSamples?: Float32Array
  settings: Pick<Settings, 'strictness' | 'songMode' | 'latencyMs'>
  /** compare the voice as a whole too, moved by this many semitones (whole octaves); 'auto' goes by the take. Not in song mode */
  emulate?: { shift: number | 'auto' }
}
export interface EngineApi {
  /** loads model, dictionary and accents; idempotent */
  init(): Promise<void>
  analyzeMedia(analysisUrl: string, opts: AnalyzeOptions): Promise<PitchTrack>
  analyzeSamples(samples: Float32Array, sampleRate: number): Promise<PitchTrack>
  serializeTrack(t: PitchTrack): unknown
  /** null if the data is missing, corrupt or from an older version */
  deserializeTrack(data: unknown): PitchTrack | null
  /** reads just [start,end] of the analysis WAV with a Range request */
  loadSamples(analysisUrl: string, start: number, end: number): Promise<Float32Array>
  /** phrases cut at pauses, for media without subtitles; text is '' */
  findPhrases(t: PitchTrack): Cue[]
  listMics(): Promise<{ deviceId: string; label: string }[]>
  openMic(deviceId?: string): Promise<MicSession>
  /** plays clicks and listens for them; null when it can't hear them */
  calibrateLatency(deviceId?: string): Promise<number | null>
  analyzeText(text: string): Promise<LineText>
  /** the pitch accent dictionary */
  searchWords(q: WordQuery): Promise<DictWord[]>
  /** the entry of a word as it stands in a text; null when the dictionary doesn't have it */
  wordEntry(w: { surface: string; /** dictionary form */ lemma?: string; reading?: string; pos?: string }): Promise<WordEntry | null>
  /** when each mora is spoken, from acoustics plus word timings if present.
   *  Pass `samples` (what loadSamples(url, start, end) returned) when at hand: clearly more exact, above all over music */
  alignMorae(line: LineText, track: PitchTrack, start: number, end: number, words?: CueWord[], samples?: Float32Array): MoraTiming[]
  /** the same in the background, for long stretches */
  placeMorae(line: LineText, track: PitchTrack, start: number, end: number, words?: CueWord[], samples?: Float32Array): Promise<MoraTiming[]>
  /** speaker-relative semitone curve for drawing; t in media seconds */
  toSemitones(track: PitchTrack, start: number, end: number): { points: CurvePoint[]; centreHz: number }
  scoreTake(input: ScoreInput): Promise<TakeResult>
  /** the take with the original's melody, in the learner's own voice, height and timing; null when there is too little voice.
   *  places: moments of the recording and the moments of the line (seconds from its start) that belong to them.
   *  middleHz: put the voice at this height instead of its own */
  correctPitch(take: Recording, original: CurvePoint[], places: [take: number, line: number][], rate: number, middleHz?: number): Promise<Recording | null>
  /** how the pitch moved in a word that was just said; null when there is no voice in it */
  measureMelody(take: Recording, kana: string[]): Promise<SpokenMelody | null>
  /** how long the beats of a word are, laid out as each word of a sound pair; null when there is no voice in it */
  measurePair(take: Recording, short: string[], long: string[], kind: PairKind): Promise<PairMeasure | null>
  /** which sound mora `at` of a word began with; `target` is the one it should be. null when there is no voice in it */
  judgeOnset(take: Recording, kana: string[], at: number, target: OnsetTarget): Promise<OnsetVerdict | null>
  encodeWav(rec: Recording): ArrayBuffer
  toRomaji(kana: string): string
}
