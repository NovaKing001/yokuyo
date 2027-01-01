/**
 * The contract between the three parts of the app:
 *   src/main + src/preload  media, downloads, files, Anki   (exposed as window.yokuyo : YokuyoApi)
 *   src/engine              pitch, Japanese text, scoring    (imported from '@engine' : EngineApi)
 *   src/renderer            interface
 * Times are SECONDS on the media clock unless a name ends in Ms.
 */

import type { ListFile } from './word-list'
import type { Picked } from './anki'
import type { OnsetTarget, OnsetVerdict } from '../engine/core/onset'
import type { FuriganaWords } from './furigana'
import type { Book, BookChapter, BookDirection, BookFont, BookFoot, BookPage, BookFlow, BookFurigana, BookPatch, BookPlace, BookWords, NewBook } from './books'
import type { ThemeChoice } from './themes'
import type { CustomShortcuts } from './shortcuts'

// ───────────── Library ─────────────
export type MediaKind = 'video' | 'audio'
export type MediaSource =
  | { type: 'youtube'; url: string; videoId: string; channel?: string }
  | { type: 'local'; path: string }
  | { type: 'sample' }
  /** said by the synthetic voice; accents: where the pitch falls in each accent phrase of each sentence */
  | { type: 'voice'; text: string; style: number; accents: number[][]; /** a sentence practiced from a book; not listed anywhere */ book?: { id: string; title: string; place: BookPlace } }
  /** lines recorded by asbplayer in the browser, one after the other; key: which video they are from */
  | { type: 'asbplayer'; key: string }
  /** on the learner's own server. hls: the server has to convert it while it plays. audio: the Japanese sound, as a stream of
   *  the file and as the how-manieth sound of it */
  | { type: 'jellyfin'; serverId: string; itemId: string; sourceId: string; streaming: 'direct' | 'hls'; audio?: { index: number; nth: number } }

export type SubtitleOrigin = 'youtube' | 'youtube-auto' | 'local' | 'whisper' | 'generated' | 'sample' | 'voice' | 'asbplayer' | 'jellyfin' | 'jimaku'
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
/** A word that is read in another way than the dictionary would. */
export interface Reading {
  /** where the word starts in the text of the line, with line breaks as spaces */
  at: number
  text: string
  /** hiragana */
  kana: string
  /** heard in the original, or put right by the learner */
  by: 'ear' | 'hand'
}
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
  /** words of this line that are read in another way than the dictionary would */
  readings?: Reading[]
  /** the original was listened to for them; quick: without the pitch model, as while watching */
  heard?: 'quick' | 'full'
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
  /** the subtitles whose signs and songs are drawn over the video; NO_SIGNS for none, and without it, the app picks */
  signsSubtitleId?: string
  bestScore?: number
  takeCount: number
  /** the local original can't be found (moved, deleted or its drive isn't mounted) */
  missing?: boolean
  /** can be watched, but its sound has to be fetched before it can be practiced */
  watchOnly?: boolean
}
export type MediaPatch = Partial<Pick<MediaItem,
  'title' | 'lastOpenedAt' | 'lastPositionSec' | 'activeSubtitleId' | 'translationSubtitleId' | 'signsSubtitleId'>>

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
  /** jellyfin: fetches the sound of something on the server, for practicing */
  kind: 'download' | 'import' | 'transcribe' | 'jellyfin'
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
/** Where a sentence to practice is from. spoken: the same sentence with words in kana that the voice would misread */
export interface SpokenBook { id: string; title: string; place: BookPlace; spoken?: string }

// ───────────── asbplayer ─────────────
export interface AsbStatus {
  on: boolean
  /** a browser with asbplayer in it is connected */
  connected: boolean
  /** what asbplayer has to be given as its WebSocket server */
  address: string
  /** why nothing can connect */
  error?: string
  /** this asbplayer lacks something that is needed */
  old?: boolean
  /** it can say where the video is */
  follows?: boolean
}
export interface AsbVideo { id: string; title: string; /** in the tab that is in front */ active: boolean; subtitles: boolean }
/** Seconds on the clock of the video in the browser. taken: it is in the library already */
export interface AsbLine { key: string; text: string; start: number; end: number; translation?: string; taken?: boolean }
export interface AsbPosition { sec: number; paused: boolean; /** changes when the subtitles do */ revision: number }
/** A line that was mined in asbplayer, sound included. */
export interface AsbMined { id: string; text: string; site?: string; taken?: boolean }
/** Where a line is in the library. */
export interface AsbTaken { mediaId: string; at: number }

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
  /** note field name -> its text, with markers for what is filled in (shared/anki.ts); a field that isn't here stays empty */
  fields: Record<string, string>
  /** what is highlighted in the pop-up dictionary is bold on the card */
  boldPicked: boolean
  tags: string[]
  /** also make cards for single words, from the pop-up dictionary and while watching */
  wordCards: boolean
  /** AnkiConnect's own password; empty when it has none */
  apiKey: string
  /** what to do when the first field is on another card already */
  duplicates: AnkiDuplicates
  /** cards made while Anki is closed wait for it */
  waitForAnki: boolean
  /** shows each new card before it goes to Anki */
  checkFirst: boolean
  /** the pop-up shows when a word has a card, and opens it */
  showCards: boolean
  /** sound kept before and after the line, in ms */
  padBefore: number
  padAfter: number
}
/** Where a picture came from, as far as that is known. */
export interface PictureOrigin { title?: string; by?: string; license?: string; url?: string }
export interface WordPicture { word: string; kana: string; /** at media://picture/ */ file: string; from?: PictureOrigin }
/** A picture that Yokuyo found by itself; `file` as in WordPicture */
export interface AutoPicture { file: string; from: PictureOrigin }
/** Someone saying a word, and the site that has it */
export interface WordRecording { bytes: ArrayBuffer; from: string }
export interface FoundPicture { /** a data: address */ thumb: string; small: string; large: string; from: PictureOrigin }
export type PictureSite = 'google' | 'bing' | 'irasutoya'
export type PictureWebEvent =
  | { type: 'state'; loading: boolean; back: boolean }
  | { type: 'taking' }
  | { type: 'picked'; bytes: ArrayBuffer; mime: string; url: string }
  | { type: 'error'; message: string }
  | { type: 'close' }
/** stop: say so and add nothing; update: put the line on the card that is there; allow: add a second card */
export type AnkiDuplicates = 'stop' | 'update' | 'allow'
/** What a field can be for, by its name. Until 1.14.2 this was also all that could be chosen for one. A card for a word can hold more than a card for a line. */
export type AnkiWordSource = 'word' | 'wordReading' | 'wordFurigana' | 'wordMeaning' | 'allMeanings' | 'accent' | 'accentPattern' | 'wordPicture'
export type AnkiFieldSource = 'none' | 'sentence' | 'sentenceFurigana' | 'sentenceAudio' | 'picture' | 'translation' | 'source' | AnkiWordSource
export interface AnkiWord {
  word: string
  kana: string
  /** in Anki's way of writing it: 天気[てんき] */
  furigana?: string
  accents: number[]
  /** names of the patterns, heiban and so on */
  patterns?: string[]
  /** the English one that comes with the app */
  meaning?: string
  /** every spelling, for the added dictionaries */
  spellings: string[]
  /** where it stands in the sentence, in characters */
  at?: [from: number, to: number]
  /** the text that was highlighted in the pop-up dictionary, and where it stands in the definitions */
  picked?: { text: string; at: Picked[] }
}
/** Pictures of a card: from the recording, the one of its word (or else from the recording), or as many as there are fields for. */
export type AnkiPicture = 'both' | 'video' | 'word' | 'none'
/** The status of a word from the moment its card is in Anki. */
export interface AnkiThen { level: KnownLevel; /** every way the word is written */ words: string[]; /** goes up with the card of this word */ rise?: string }
/** What one dictionary says, without its looks. */
export interface AnkiMeaning { id: string; title: string; text: string }
interface AnkiCard {
  /** update: fills the note in `noteId` */
  mode: 'new' | 'update-last' | 'update'
  noteId?: number
  sentence: string
  sentenceFurigana?: string
  translation?: string
  /** makes it a card for this word */
  word?: AnkiWord
  /** in place of the setting */
  duplicates?: AnkiDuplicates
  /** the definition comes from this dictionary, or from 'all'; without it from where the fields say */
  dictionary?: string
  /** without it, 'both' */
  picture?: AnkiPicture
  then?: AnkiThen
}
/** A line of a recording. */
export interface AnkiMediaRequest extends AnkiCard {
  book?: undefined
  mediaId: string
  start: number
  end: number
  /** the moment for the picture; without it the middle of the line */
  shotAt?: number
}
/** A sentence of a book: no picture, and its sound is the synthetic voice if that is installed. */
export interface AnkiBookRequest extends AnkiCard {
  book: { title: string; chapter?: string; /** the sentence with words in kana that the voice would misread */ spoken?: string }
}
export type AnkiRequest = AnkiMediaRequest | AnkiBookRequest
export interface AnkiResult {
  /** 0 while the card is waiting for Anki */
  noteId: number
  status: 'added' | 'updated' | 'duplicate' | 'waiting'
  /** the first field of the note, as plain text */
  title?: string
  /** for anki.undo, until Yokuyo is closed */
  undo?: string
  /** by which it can be dropped while it is waiting */
  waitingId?: string
  /** why it is waiting */
  reason?: string
}
/** A card that was made while Anki was closed. */
export interface AnkiWaiting {
  id: string
  title: string
  sentence: string
  at: number
  /** why Anki refused it; it is not tried again by itself then */
  problem?: string
  duplicate?: boolean
}

// ───────────── Known words ─────────────
/** As asbplayer counts: 0 uncollected, 1 unknown, 2 learning, 3 graduated, 4 young, 5 mature; -1 ignored. A word without a level counts as 0. */
export type KnownLevel = -1 | 0 | 1 | 2 | 3 | 4 | 5
export type KnownLook = 'line' | 'text' | 'both'
/** Words with their level, by where the level comes from. What was marked in Yokuyo counts first, then the user's own list, then asbplayer, then Anki. */
export interface KnownWords {
  own: Record<string, KnownLevel>
  /** from word lists that the user added */
  list?: Record<string, KnownLevel>
  /** as they stood in a text */
  asb: Record<string, KnownLevel>
  /** in their dictionary form */
  asbBase: Record<string, KnownLevel>
  anki: Record<string, KnownLevel>
  /** words that follow another one, as the user chose it: see shared/parents.ts */
  parents?: Record<string, string>
  /** whether words follow their parents at all; only false turns it off */
  follow?: boolean
  /** cries such as うわっ count as ignored as long as they have no level */
  skipCries?: boolean
  /** hiragana: the words with a level that are surely meant by it, かばん: 鞄 */
  kana?: Record<string, string[]>
  /** the pieces in lists from other programs that count for a word as long as the list doesn't have the word itself: 自分: [自分で]. See known/clean.ts */
  pieces?: Record<string, string[]>
  /** which words from asbplayer and Anki the built-in dictionary has, of those that may be grammar and no word: ありがとうございます, but not されるの */
  real?: ReadonlySet<string>
}
export interface KnownChange { status: KnownStatus; words?: KnownWords; mark?: { word: string; level: KnownLevel | null }; link?: { word: string; parent: string | null } }
export interface KnownStatus {
  own: number
  list?: { words: number; at: number } | null
  asb: { words: number; at: number } | null
  anki: { words: number; at: number; error?: string; /** the fields that words are read from: note type, then field */ fields: [string, string][] } | null
  busy: boolean
}
export type SignsWanted = 'signs' | 'all'
/** Subtitles that draw something in a look of their own, and how many lines of it. */
export interface SignTrack { trackId: string; signs: number; songs: number }
/** Something that is drawn over the video, so that it isn't shown as a subtitle too. */
export interface DrawnLine { start: number; end: number; text: string; song?: boolean }
/** ass: a script with only these lines; fonts: media:// addresses. Times are those of the file, without the nudge */
export interface DrawnSigns { ass: string; fonts: string[]; lines: DrawnLine[] }
/** While watching: straight through, stopping after each line, or jumping over the parts where nobody speaks */
export type WatchPlay = 'through' | 'pause' | 'skip'
/** hover: over subtitles and definitions by pointing, elsewhere with Shift; shift: only with Shift; click: only by clicking */
export type PopupTrigger = 'hover' | 'shift' | 'click'
export type PopupLayout = 'above' | 'under' | 'full'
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
  /** loop mode: after every two rounds, one without the curves and the marks on the kana */
  loopHide: boolean
  /** lines that were looped come up on the Review page over the next days, to be said without sound or graph */
  loopNextDay: boolean
  /** the loop playlist: whether it is shown at all, how often each line comes round, and whether it starts over */
  playlist: boolean
  playlistRounds: number
  playlistRepeat: boolean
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
  /** in Practice and the review, on every word: there the line has to be read aloud */
  showFurigana: boolean
  watchFurigana: boolean
  /** in Watch: furigana only on words with one of the statuses in `furiganaLevels`. Books have `bookFurigana` */
  furiganaByStatus: boolean
  /** the statuses that get furigana where it goes by status, in books too */
  furiganaLevels: KnownLevel[]
  /** there, also on what is never marked with a status: 校 in モデル校, numbers */
  furiganaPlain: boolean
  /** words that always or never have furigana in Watch and books */
  furiganaWords: FuriganaWords
  showRomaji: boolean
  /** the line in phonetic script */
  showIpa: boolean
  /** words with several readings get the one that is heard in the original */
  hearReadings: boolean
  showAccent: boolean
  showTranslation: boolean
  saveTakes: boolean
  libraryDir?: string
  ytdlpPath?: string
  ffmpegPath?: string
  /** e.g. 'firefox', lets yt-dlp use that browser's YouTube cookies; user opt-in */
  cookiesFromBrowser?: string
  /** a button at words that tries their accent alone, with が and in sentences */
  wordSentences: boolean
  whisperModel: WhisperModelId
  /** cut the lines Whisper writes into natural phrases */
  whisperPhrases: boolean
  /** let Whisper use the graphics card when there is one */
  whisperGpu: boolean
  /** the keys of the shortcuts that were changed; all others have their defaults */
  shortcuts: CustomShortcuts
  /** a whisper-cli of the user's own */
  whisperPath?: string
  /** let Whisper say what it heard in each take; never changes the grade */
  checkWords: boolean
  /** which synthetic voice says typed sentences */
  voiceStyle: number
  dailyGoalLines: number
  /** let asbplayer in the browser connect, on this port */
  asbplayer: boolean
  asbplayerPort: number
  onboarded: boolean
  /** lets go of the dictionary and the pitch model when nothing has needed them for a while */
  freeMemory: boolean
  /** ask GitHub once a day whether there is a new version */
  checkUpdates: boolean
  /** the parts of the app that are switched off, see shared/parts.ts. Some have a setting of their own instead */
  partsOff: string[]
  /** the Watch page and its buttons */
  watchMode: boolean
  watchPlay: WatchPlay
  /** the translation is out of focus until the pointer is on it */
  watchBlur: boolean
  /** the video waits while the pointer is on the subtitles */
  watchHoverPause: boolean
  /** when a video ends, it says how many words there are to learn and offers cards for them */
  watchEndCards: boolean
  /** the video stops after a line with words of the statuses in `watchStopLevels` */
  watchStop: boolean
  watchStopLevels: KnownLevel[]
  /** how many of them a line may have, 1..5; 1 is i+1, 0 is any number */
  watchStopWords: number
  /** Many Anki cards at once: the statuses whose words are listed, and only sentences where no other word has one of them */
  cardLevels: KnownLevel[]
  cardAlone: boolean
  /** the id of a dictionary, 'all', or empty for what the fields say */
  cardDictionary: string
  cardPicture: AnkiPicture
  /** the status once the card is in Anki; 0 leaves it */
  cardStatus: number
  /** and then it goes up with the card */
  cardRise: boolean
  /** the pop-up dictionary opens then, at the first of these words */
  watchStopOpen: boolean
  /** size of the subtitles, 1 = normal */
  watchSize: number
  /** the list of lines beside the video */
  watchList: boolean
  /** highlights the word under the pointer, also without the pop-up */
  hoverWord: boolean
  /** what .ass subtitles draw over the video in their own look: nothing, only signs, or songs too */
  watchSigns: 'off' | SignsWanted
  /** each word lights up while it is said */
  watchSpoken: boolean
  /** for that, the sound of Jellyfin videos comes from the server as well; without it the moments are guessed */
  watchSpokenJellyfin: boolean
  popupDictionary: boolean
  popupTrigger: PopupTrigger
  /** pointing at a word in a pop-up opens another one; while off, only the key does */
  popupInside: boolean
  /** the video waits while a word is open */
  popupPause: boolean
  /** closes the pop-up some time after the pointer has left it, also one that was clicked */
  popupAutoClose: boolean
  popupCloseSec: number
  /** size of what is in the pop-up, 1 = normal */
  popupText: number
  /** in rem */
  popupWidth: number
  /** the most it takes, in pixels; it is never higher than the window allows */
  popupHeight: number
  /** 1 = nothing shows through */
  popupSolid: number
  /** '' for the font of the app, see shared/popup.ts */
  popupFont: string
  /** less space between everything */
  popupCompact: boolean
  /** the word stays at the top while the rest scrolls */
  popupStick: boolean
  /** above, under: the definition right below the word, whose reading is above or under it; full: every button and choice in sight */
  popupLayout: PopupLayout
  /** one dictionary at a time, with arrows to the next */
  popupOneDict: boolean
  /** the parts that are left out, see shared/popup.ts */
  popupHide: string[]
  /** pictures for words, in the pop-up and in whole entries */
  wordPictures: boolean
  /** beside the definition, or across the pop-up */
  pictureSize: 'small' | 'wide'
  /** added after the word on Google and Bing, such as イラスト */
  pictureSuffix: string
  /** a card for a word gets its picture */
  pictureOnCards: boolean
  /** words without a picture get one from いらすとや */
  pictureAuto: boolean
  /** words are said by real people, from JapanesePod101 and Wiktionary */
  wordRecordings: boolean
  jellyfin: boolean
  /** fetches Japanese subtitles from Jimaku by itself for videos that have none */
  jimakuAuto: boolean
  /** reading books */
  bookDirection: BookDirection
  bookFlow: BookFlow
  /** size of the text in pixels, 14..48 */
  bookSize: number
  /** height of a line, 1.5..3 times the text */
  bookSpacing: number
  /** 0 narrow .. 1 wide */
  bookMargin: number
  bookFurigana: BookFurigana
  /** by status, the furigana that the book prints shows anyway; the status only decides about the rest */
  bookKeepPrinted: boolean
  /** word statuses in books. They also need `knownWords` */
  bookStatuses: boolean
  /** marks words of the best level in books too; `knownAll` is for everywhere else */
  bookKnownAll: boolean
  bookPage: BookPage
  /** how many of each a page holds */
  bookWords: number
  bookPhrases: number
  bookSentences: number
  bookParagraphs: number
  /** a page of so many words ends with a sentence, so that it may hold a few more or less */
  bookWhole: boolean
  bookFont: BookFont
  /** the name of an installed font, for `own` */
  bookFontName: string
  /** 400 or 700 */
  bookBold: boolean
  /** space between letters, 0..0.3 of their size */
  bookLetters: number
  /** size of the furigana, 0.35..0.7 of the text */
  bookRuby: number
  /** empty space between paragraphs, in lines */
  bookParaSpace: number
  /** the first line of a paragraph begins one letter further in */
  bookIndent: boolean
  /** the most letters in a line */
  bookLine: number
  /** a theme for books only; empty: the one of the app */
  bookTheme: ThemeChoice | ''
  bookFoot: BookFoot
  /** pages fade in */
  bookFade: boolean
  /** the reader's own CSS for the text of books */
  bookCss: string
  anki: AnkiSettings
  /** marks the words of a subtitle that aren't well known yet */
  knownWords: boolean
  /** words that no dictionary in use has count as ignored. Nothing is saved for them */
  knownSkipMissing: boolean
  /** cries, sighs and laughs count as ignored. Nothing is saved for them */
  knownSkipCries: boolean
  /** a word without a status of its own shows the one of its parent */
  knownParents: boolean
  /** how it is shown: a line under the word, the word in color, or both */
  knownLook: KnownLook
  /** words of the best level are marked too */
  knownAll: boolean
  /** marks the words in the lists of lines too */
  knownInList: boolean
  /** reads from Anki how well words are known */
  knownFromAnki: boolean
  /** only cards of this deck; empty means all */
  knownDeck: string
  /** note type: the field with the word, '' to leave the note type out; the others are guessed */
  knownFields: Record<string, string>
  /** level: the user's own name for it, where it isn't the usual one */
  knownNames: Record<string, string>
  /** level: the user's own color for it, "#rrggbb", where it isn't the usual one */
  knownColors: Record<string, string>
  /** what words fill with while the original says them, #rrggbb; '' is the color of the theme */
  spokenColor: string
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
  /** what isn't a word to learn: こと, さん and other words that only go with others, names, numbers, cries such as うわっ */
  kind?: 'grammar' | 'name' | 'number' | 'cry'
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
  /** the text has it in kana, and it could be another word or a rare one, so what is said about the kana isn't said about this word */
  guess?: boolean
}

/** A word found at a place in a text; the longest that fits comes first. */
export interface ScanWord {
  /** the characters it covers, with its endings */
  from: number
  to: number
  /** dictionary form */
  word: string
  /** hiragana, '' when it isn't known for the dictionary form */
  reading: string
  /** null: the accent dictionary doesn't have it, but an added one might */
  entry: WordEntry | null
  /** the word of the text itself, and neither a phrase around it nor a part of it. Never for particles and endings */
  whole?: boolean
  /** a cry, a sigh or a laugh */
  cry?: boolean
  /** which form the text has: 'potential', 'negative', 'past' */
  forms?: string[]
  /** the word of the text when this is the one it is made from: 書ける for 書く */
  of?: string
  /** only for a phrase of several tokens: the word it takes its status from, as it would be opened alone, or none. `only`: the rest is endings and particles, so 自分で is 自分 */
  about?: { words: ScanWord[]; only: boolean }
}

/** What the pop-up may open at a token, without what it says about it: see ScanWord */
export interface OpensAt {
  from: number
  to: number
  word: string
  whole?: boolean
  of?: string
  about?: { words: OpensAt[]; only: boolean }
  /** of the built-in dictionary; `bare`: without a meaning */
  entry?: { word: string; also?: string[]; guess?: boolean; bare?: boolean }
}

/** A dictionary the learner has added, or (builtIn) the English meanings that come with the app. In the order they are shown. */
export interface Dictionary {
  id: string
  title: string
  enabled: boolean
  builtIn?: boolean
  /** the definitions the learner wrote; only listed while there are any */
  mine?: boolean
  /** definitions in it */
  entries: number
  /** pitch accents in it */
  pitches: number
  /** how often words are used; missing in dictionaries added before 1.15 */
  frequencies?: number
  /** its numbers say how many times a word was found, so more is more common. Otherwise they are ranks, and 1 is the most common word */
  counts?: boolean
  bytes: number
  revision?: string
  author?: string
  about?: string
  attribution?: string
}
export interface AddedDictionaries {
  added: Dictionary[]
  failed: { name: string; error: string }[]
  /** of a collection: how many were there already, just as new */
  same?: number
  /** how many of `added` took the place of an older edition */
  replaced?: number
  /** of a collection: names of those with only single kanji in them, or nothing */
  unusable?: string[]
}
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
  /** sizes in pixels, or in em; mono: only its shape counts, and it takes the colour of the text; sign: as large as a letter */
  image?: { path: string; width?: number; height?: number; em?: boolean; mono?: boolean; sign?: boolean; alt: string }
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
/** A line in the loop playlist, or only some words of it. */
export interface PlaylistLine {
  id: string
  mediaId: string
  cueId: string
  /** the whole line */
  cueText: string
  cueStart: number
  cueEnd: number
  /** the words to loop, counted in tokens of the line */
  part?: { range: WordRange; text: string }
  addedAt: number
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
/** How strictly a take was graded. */
export interface Grading { strictness: number; song: boolean }
/** A graded take, with everything that has to be alike before its score can be held against another one. */
export interface Measure extends Grading {
  score: number
  /** what was said, and which stretch of the original it was compared with */
  text: string
  start: number
  end: number
  rate: number
}
/** Something that happened to a line that is looped: rounds of it, a take of it, or that it was taken out. */
export interface LoopedEntry {
  /** the line, under a name of its own: cues get new ids when the subtitles are edited */
  line: string
  looped?: Pick<PlaylistLine, 'mediaId' | 'cueId' | 'cueText' | 'cueStart' | 'cueEnd' | 'part'>
  /** said without sound or graph, the first try of the day */
  cold?: Measure
  /** said right after the loop, with the graph */
  graph?: Measure
  drop?: true
  at: number
}
/** Where a word was said when its accent was tried in several places. */
export type WordSetting = 'alone' | 'particle' | 'sentence'
/** unsure: it could not be judged; none: this can't be judged at all, so it was only compared */
export type WordAnswer = 'right' | 'wrong' | 'unsure' | 'none'
export interface WordTryResult {
  where: WordSetting
  answer: WordAnswer
  /** wrong: where it fell instead, 0 = it didn't */
  heard?: number
  /** wrong at first and right later */
  later?: true
  /** the sentence */
  text?: string
}
/** One round through the settings of a word. */
export interface WordTry {
  word: string
  kana: string
  /** where the word should fall, 0 = never */
  accent: number
  results: WordTryResult[]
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
  /** the readings that were in use, where they aren't those of the dictionary; counted in cueText */
  readings?: Reading[]
  /** semitone deltas by kana, for the weak-spots view */
  morae: SavedMora[]
  /** how far the voice moved in this take and in the original, in semitones; absent in takes from before 1.5 */
  span?: { yours: number; original: number }
  /** set when the speaker's voice was being emulated; `total` then counts it too */
  voice?: VoiceMatch
  /** set when the line was said alone, by the usual grading: neither along with the original nor in a speaker's voice; absent in takes from before 1.10 */
  alone?: Grading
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

// ───────────── Jellyfin ─────────────
export interface JellyfinStatus {
  signedIn: boolean
  /** its name and address */
  server?: string
  url?: string
  user?: string
  /** the sign-in is locked away by the desktop's password store; false: only the permissions of the file protect it */
  locked?: boolean
}
export interface JellyfinEntry {
  id: string
  title: string
  about: string
  kind: 'folder' | 'media'
  imageUrl?: string
  /** its picture is wider than high */
  wide: boolean
  /** how far it was watched, 0..1 */
  progress?: number
  watched?: boolean
}
export interface JellyfinHome { libraries: JellyfinEntry[]; resume: JellyfinEntry[]; next: JellyfinEntry[] }
export interface JellyfinPage { title: string; entries: JellyfinEntry[]; total: number; start: number }
export interface JellyfinReport { event: 'start' | 'progress' | 'stop'; at: number; paused: boolean }

// ───────────── Jimaku ─────────────
/** ready: there is a key. locked: the desktop's password store keeps it */
export interface JimakuStatus { ready: boolean; locked?: boolean }
export interface JimakuEntry { id: number; /** in Japanese, if Jimaku has that */ name: string; romaji?: string; english?: string; anime: boolean; movie: boolean }
/** what the video seems to be */
export interface JimakuGuess { query: string; episode?: number }
export interface JimakuFound { guess: JimakuGuess; /** the best first */ entries: JimakuEntry[]; /** the entry that is surely the right one */ sure?: number }
/** other: an archive or a picture format that Yokuyo can't open. changed: 0 when it isn't known */
export interface JimakuFile { name: string; size: number; changed: number; kind: 'subtitle' | 'zip' | 'other'; /** it is for the wanted episode */ fits: boolean }
/** The best first, those for the episode before the others. fitting: how many are for the episode */
export interface JimakuFiles { files: JimakuFile[]; fitting: number }
/** late: its lines go on after the end of the video. inside: an archive with several files, one of which has to be chosen */
export type JimakuAdded = { item: MediaItem; trackId: string; name: string; lang: string; late?: boolean } | { inside: JimakuFiles }

// ───────────── Books ─────────────
/** A file that is about to become a book. The page parses it, because only the page has a safe HTML parser. */
export type BookSource = { id: string; name: string } & (
  /** the text files of the EPUB by their path in it; the pictures stay behind and are named by their path. sizes: of the pictures, in pixels */
  | { kind: 'epub'; files: Record<string, string>; images: Record<string, { width: number; height: number }> }
  /** guess: the encoding it was read with; a file can be read again with another one */
  | { kind: 'html' | 'text'; text: string; encoding: string }
  | { kind: 'error'; error: string }
)

// ───────────── window.yokuyo ─────────────
/** What a report about a problem says about the app and the computer. */
export interface AboutApp { version: string; system: string; kernel: string; desktop?: string }
/** One version as it was published. */
export interface Release { version: string; /** Markdown */ notes: string; at: number }
export interface UpdateStatus {
  current: string
  checkedAt?: number
  /** every version newer than this one, the newest first */
  news: Release[]
  /** the newest one isn't wanted */
  skipped: boolean
  /** Yokuyo can fetch the newest one itself: it runs as an AppImage or was installed on Windows, and the release has a file with a checksum */
  canInstall: boolean
  /** of that file, in bytes */
  size?: number
  stage?: 'downloading' | 'ready'
  /** 0 to 1 */
  progress?: number
  /** where the new version is, when it didn't take the place of the old one */
  savedAs?: string
  /** the new version is an installer, which runs at the restart */
  installer?: boolean
}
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
    /** puts the starter lesson back; does nothing while it is there */
    addSample(): Promise<void>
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
    /** Keeps how the words of a line are read, for all tracks of this recording. What was put right by hand goes for every line with this text. */
    saveReadings(mediaId: string, line: Pick<Cue, 'text' | 'start' | 'readings' | 'heard'>): Promise<void>
    remove(mediaId: string, trackId: string): Promise<MediaItem>
    /** asks where to save a track as .srt, with its offset; the path, or null when nothing was chosen */
    saveFile(mediaId: string, trackId: string): Promise<string | null>
    /** shows a file that saveFile wrote since the app started */
    showFile(path: string): Promise<void>
    /** takes back a remove; possible until the app is closed */
    restore(mediaId: string, trackId: string): Promise<MediaItem>
  }
  signs: {
    /** the subtitles that have signs or songs. Slow the first time, when the fonts are fetched from the video */
    list(mediaId: string): Promise<SignTrack[]>
    draw(mediaId: string, trackId: string, want: SignsWanted): Promise<DrawnSigns>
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
    /** says it and puts it in the library; the same sentence again gives the same item. Without accents the voice decides.
     *  With a book it is listed nowhere, and goes again by itself unless it is practiced or saved */
    say(text: string, style: number, accents?: number[][], book?: SpokenBook): Promise<MediaItem>
    /** just the sound of a word, as WAV file bytes */
    word(word: VoiceWord, style: number): Promise<ArrayBuffer>
    /** one sentence, without putting it in the library: the sound as WAV file bytes, and where and how it is said in there */
    sentence(text: string, style: number, accents?: number[][]): Promise<{ wav: ArrayBuffer; cue: Cue }>
    /** a word for the library, so that it can be practised */
    sayWord(word: VoiceWord, style: number): Promise<MediaItem>
  }
  asbplayer: {
    status(): Promise<AsbStatus>
    videos(): Promise<AsbVideo[]>
    lines(videoId: string): Promise<AsbLine[]>
    /** null when this asbplayer can't tell */
    position(videoId: string): Promise<AsbPosition | null>
    /** plays the line in the browser, records it and adds it to the library; `again` replaces an earlier recording */
    take(videoId: string, key: string, again?: boolean): Promise<AsbTaken>
    /** newest first */
    mined(): Promise<AsbMined[]>
    takeMined(id: string): Promise<AsbTaken>
    onChange(cb: (s: AsbStatus) => void): () => void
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
    /** Yomitan or Yomichan .zip files, or the .json with all of Yomitan's dictionaries; without paths the learner is asked for them. null when nothing was chosen */
    add(paths?: string[]): Promise<AddedDictionaries | null>
    cancelAdd(): Promise<void>
    /** writes the learner's own definition of a word, or takes it away when the text is empty. was: the reading it had until now */
    define(word: string, kana: string, text: string, was?: string): Promise<void>
    enable(id: string, enabled: boolean): Promise<Dictionary[]>
    /** by: places up (negative) or down */
    move(id: string, by: number): Promise<Dictionary[]>
    remove(id: string): Promise<Dictionary[]>
    lookup(words: string[], kana: string): Promise<OwnFound[]>
    /** words that begin with this */
    search(text: string, limit?: number): Promise<OwnWord[]>
    /** which of these words any added dictionary has */
    known(words: string[]): Promise<string[]>
    /** the start of each meaning, from the first dictionary that has the word */
    glosses(words: GlossQuery[]): Promise<string[]>
    onChange(cb: (all: Dictionary[]) => void): () => void
    /** without a name when nothing is being added any more */
    onProgress(cb: (p: { name?: string; progress?: number; /** the dictionary of a collection that is being read */ now?: string }) => void): () => void
  }
  /** `save` replaces the whole list */
  playlist: { list(): Promise<PlaylistLine[]>; save(lines: PlaylistLine[]): Promise<PlaylistLine[]> }
  /** how words went alone, with が and in sentences; oldest first */
  wordTries: { list(): Promise<WordTry[]>; save(t: Omit<WordTry, 'at'>): Promise<WordTry> }
  books: {
    list(): Promise<Book[]>
    /** Reads files and hands back what the page needs to turn them into books; asks for files when it isn't given any. See src/main/books */
    read(paths?: string[]): Promise<BookSource[]>
    /** the text of an HTML or text file that was read, in another encoding */
    decode(sourceId: string, encoding: string): Promise<string>
    /** stores a book that was read, or pasted text, which has no source */
    save(book: NewBook, sourceId?: string): Promise<Book>
    /** throws away a source that didn't become a book */
    forget(sourceId: string): Promise<void>
    chapter(id: string, index: number): Promise<BookChapter>
    update(id: string, patch: BookPatch): Promise<Book>
    remove(id: string): Promise<void>
    /** every place with this text, at most 200 */
    search(id: string, text: string): Promise<{ place: BookPlace; before: string; hit: string; after: string }[]>
    words(id: string): Promise<BookWords | null>
    saveWords(id: string, words: BookWords): Promise<void>
    onChange(cb: (books: Book[]) => void): () => void
  }
  pictures: {
    list(): Promise<WordPicture[]>
    /** a JPEG or PNG file, already as small as it should be */
    save(word: string, kana: string, jpeg: ArrayBuffer, from?: PictureOrigin): Promise<WordPicture>
    remove(word: string, kana: string): Promise<void>
    restore(picture: WordPicture): Promise<void>
    /** null when no picture was copied */
    clipboard(): Promise<{ bytes: ArrayBuffer; type: string } | null>
    fetch(url: string): Promise<{ bytes: ArrayBuffer; type: string }>
    /** meaning: searched as well */
    search(text: string, meaning?: string): Promise<FoundPicture[]>
    /** a drawing whose title has the word; null when there is none or it is switched off */
    auto(word: string): Promise<AutoPicture | null>
    /** that drawing isn't what the word means */
    notThis(word: string): Promise<void>
    /** shows the picture search of a site over this part of the page */
    openWeb(o: { site: PictureSite; text: string; word: string; at: { x: number; y: number; width: number; height: number } }): Promise<void>
    placeWeb(at: { x: number; y: number; width: number; height: number }): Promise<void>
    goWeb(site: PictureSite, text: string): Promise<void>
    backWeb(): Promise<void>
    closeWeb(): Promise<void>
    onChange(cb: (all: WordPicture[]) => void): () => void
    onWeb(cb: (e: PictureWebEvent) => void): () => void
  }
  recordings: {
    /** null when nobody has recorded the word, or it is switched off */
    find(word: string, kana: string, /** other spellings */ also?: string[]): Promise<WordRecording | null>
  }
  review: {
    log(): Promise<ReviewEntry[]>
    save(entry: Omit<ReviewEntry, 'at'>): Promise<ReviewEntry>
  }
  /** the lines that were looped, for saying them again on another day */
  looped: {
    log(): Promise<LoopedEntry[]>
    save(entry: Omit<LoopedEntry, 'at'>): Promise<LoopedEntry>
  }
  anki: {
    ping(): Promise<{ ok: boolean; error?: string }>
    decks(): Promise<string[]>
    noteTypes(): Promise<string[]>
    fields(noteType: string): Promise<string[]>
    /** a sensible field map guessed from field names (knows Kiku, Lapis and similar) */
    /** what its fields are for, by their names and by what the newest cards have in common */
    suggestFields(noteType: string): Promise<Record<string, string>>
    /** clips the line's audio and a video frame with ffmpeg.
     *  'update-last' fills the most recently added card, for cards just mined with Yomitan */
    send(req: AnkiRequest): Promise<AnkiResult>
    /** the sound and the picture that a card would get, as data: URLs */
    preview(req: AnkiRequest): Promise<{ audio?: string; picture?: string }>
    /** the definitions and the picture that there are for the word of a card */
    about(word: AnkiWord): Promise<{ meanings: AnkiMeaning[]; picture?: string }>
    /** pictures at these moments of a recording; only one when it has no video */
    stills(mediaId: string, times: number[]): Promise<(string | undefined)[]>
    /** takes back what send() did, by the token it gave */
    undo(token: string): Promise<void>
    /** makes a deck and a note type for Yokuyo, or finds the ones it made before */
    setUp(): Promise<{ deck: string; noteType: string; fields: Record<string, string> }>
    /** what in the settings doesn't fit Anki (any more) */
    check(): Promise<string[]>
    waiting(): Promise<AnkiWaiting[]>
    /** tries all of them, or one; `duplicates` in place of the setting */
    sendWaiting(id?: string, duplicates?: AnkiDuplicates): Promise<void>
    dropWaiting(id: string): Promise<void>
    /** the newest card of a word written like one of these; null when there is none, or Anki is closed */
    find(words: string[]): Promise<number | null>
    /** those of many words that have a card; null when Anki can't be asked */
    findAll(words: string[]): Promise<string[] | null>
    /** `sent`: how many of them have just reached Anki */
    onChange(cb: (e: { waiting: AnkiWaiting[]; sent: number }) => void): () => void
    /** shows the card in Anki's own window */
    show(noteId: number): Promise<void>
  }
  /** the learner's own server; the page never learns the token */
  jellyfin: {
    status(): Promise<JellyfinStatus>
    signIn(o: { url: string; user: string; password: string }): Promise<JellyfinStatus>
    /** a code to confirm where the learner is signed in already */
    quickStart(url: string): Promise<{ code: string }>
    /** resolves once it was confirmed; null when stopped */
    quickWait(): Promise<JellyfinStatus | null>
    quickStop(): Promise<void>
    signOut(): Promise<JellyfinStatus>
    home(): Promise<JellyfinHome>
    browse(o: { parentId?: string; search?: string; start?: number }): Promise<JellyfinPage>
    /** puts it into the library, to be watched */
    open(id: string): Promise<MediaItem>
    /** fetches its sound, so that it can be practiced */
    prepare(mediaId: string): Promise<Job>
    report(mediaId: string, r: JellyfinReport): Promise<void>
    /** a piece of its sound, 16 kHz mono, 16 bit; nothing is stored */
    sound(mediaId: string, from: number, sec: number): Promise<ArrayBuffer>
    onChange(cb: (s: JellyfinStatus) => void): () => void
  }
  /** Japanese subtitles from jimaku.cc; the page never sees the key again once it is saved */
  jimaku: {
    status(): Promise<JimakuStatus>
    /** tries the key before it is kept */
    setKey(key: string): Promise<JimakuStatus>
    forgetKey(): Promise<JimakuStatus>
    /** looks for the video, or for what was typed */
    find(mediaId: string, query?: string): Promise<JimakuFound>
    files(mediaId: string, entry: number, episode?: number): Promise<JimakuFiles>
    add(mediaId: string, o: { entry: number; name: string; inside?: string; episode?: number }): Promise<JimakuAdded>
    /** the same without asking, when there is no doubt; null when nothing was added */
    auto(mediaId: string): Promise<JimakuAdded | null>
    onChange(cb: (s: JimakuStatus) => void): () => void
  }
  known: {
    words(): Promise<KnownWords>
    status(): Promise<KnownStatus>
    /** null takes the mark away again */
    mark(word: string, level: KnownLevel | null): Promise<void>
    /** `parent`: the word that this one follows; '' for none, null to leave it to Yokuyo again */
    link(word: string, parent: string | null): Promise<void>
    /** a file from asbplayer's Export Words; asks for one without a path. null when nothing was chosen */
    importAsb(path?: string): Promise<{ words: number; fresh: number } | null>
    forgetAsb(): Promise<void>
    /** the text of a list of words, or of each list in a .zip; asks for a file without a path. null when nothing was chosen */
    readList(path?: string): Promise<{ name: string; files: ListFile[] } | null>
    /** adds to the words of earlier lists, and changes those that are in both */
    addList(words: [string, KnownLevel][]): Promise<{ words: number; fresh: number }>
    /** takes back the last addList() */
    undoList(): Promise<void>
    forgetList(): Promise<void>
    refreshAnki(): Promise<void>
    /** `words` only when more than a mark or a link has changed */
    onChange(cb: (e: KnownChange) => void): () => void
  }
  openExternal(url: string): Promise<void>
  updates: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    /** the newest version, until there is a newer one */
    skip(version: string): Promise<UpdateStatus>
    /** downloads the newest version; it runs after a restart */
    install(): Promise<UpdateStatus>
    cancel(): Promise<void>
    restart(): Promise<void>
    onChange(cb: (s: UpdateStatus) => void): () => void
  }
  /** for a report about a problem */
  about(): Promise<AboutApp>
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
/** by: heard in the sound, given with the subtitles, or only spread over the line */
export interface SpokenTimes { timings: MoraTiming[]; by: 'sound' | 'words' | 'guess' }
export interface EngineApi {
  /** loads model, dictionary and accents; idempotent */
  init(): Promise<void>
  /** gives back the memory of the pitch model; it is loaded again when something needs it */
  lighten(): void
  /** whether to give back the memory of the dictionary too, when nothing has needed it for about two minutes.
   *  The next call then takes about two seconds longer */
  rest(on: boolean): void
  /** keeps everything loaded until the returned function is called */
  hold(): () => void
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
  /** aside: something on the side, after which the dictionary needn't stay long */
  analyzeText(text: string, aside?: boolean, readings?: Reading[]): Promise<LineText>
  /** The ways in which the word at this character can be read, the one in use first; [] when there is only one. */
  readingsAt(text: string, at: number, readings?: Reading[]): Promise<string[]>
  /** Listens which readings are said. kept: those that are settled. track: the pitch around the line, if it is known; without it the pitch model isn't needed. */
  hearReadings(line: { text: string; start: number; end: number; words?: CueWord[]; kept?: Reading[] }, samples: Float32Array, track?: PitchTrack): Promise<Reading[]>
  /** the pitch accent dictionary */
  searchWords(q: WordQuery): Promise<DictWord[]>
  /** the entry of a word as it stands in a text; null when the dictionary doesn't have it */
  wordEntry(w: { surface: string; /** dictionary form */ lemma?: string; reading?: string; pos?: string }): Promise<WordEntry | null>
  /** the words at one character of a text */
  scanText(text: string, at: number, readings?: Reading[]): Promise<ScanWord[]>
  /** for each token of these lines the words that the pop-up may open there */
  opensIn(lines: LineText[]): Promise<OpensAt[][][]>
  /** the word that each piece of text is about, 自分 for 自分で; null when it is a word itself */
  wordsIn(pieces: string[]): Promise<(string | null)[]>
  /** the kana that surely mean one of these words, written in kanji: [かばん, 鞄] */
  kanaOf(words: string[]): Promise<[kana: string, word: string][]>
  /** for each word whether wordEntry has something, for many at once */
  haveEntry(words: { surface: string; lemma?: string; reading?: string; pos?: string }[]): Promise<boolean[]>
  /** when each mora is spoken, from acoustics plus word timings if present.
   *  Pass `samples` (what loadSamples(url, start, end) returned) when at hand: clearly more exact, above all over music */
  alignMorae(line: LineText, track: PitchTrack, start: number, end: number, words?: CueWord[], samples?: Float32Array): MoraTiming[]
  /** the same in the background, for long stretches */
  placeMorae(line: LineText, track: PitchTrack, start: number, end: number, words?: CueWord[], samples?: Float32Array): Promise<MoraTiming[]>
  /** when each mora is said, without the pitch model and in the background */
  spokenTimes(input: { line: LineText; start: number; end: number; sound?: { samples: Float32Array; from: number }; words?: CueWord[]; exact?: boolean }): Promise<SpokenTimes>
  /** speaker-relative semitone curve for drawing; t in media seconds */
  toSemitones(track: PitchTrack, start: number, end: number): { points: CurvePoint[]; centreHz: number }
  scoreTake(input: ScoreInput): Promise<TakeResult>
  /** the take with the original's melody, in the learner's own voice, height and timing; null when there is too little voice.
   *  places: moments of the recording and the moments of the line (seconds from its start) that belong to them.
   *  middleHz: put the voice at this height instead of its own */
  correctPitch(take: Recording, original: CurvePoint[], places: [take: number, line: number][], rate: number, middleHz?: number): Promise<Recording | null>
  /** how the pitch moved in a word that was just said; null when there is no voice in it.
   *  inside: a whole sentence was said, and the word's first kana is this one of it */
  measureMelody(take: Recording, kana: string[], inside?: { line: LineText; from: number }): Promise<SpokenMelody | null>
  /** how long the beats of a word are, laid out as each word of a sound pair; null when there is no voice in it */
  measurePair(take: Recording, short: string[], long: string[], kind: PairKind): Promise<PairMeasure | null>
  /** which sound mora `at` of a word began with; `target` is the one it should be. null when there is no voice in it */
  judgeOnset(take: Recording, kana: string[], at: number, target: OnsetTarget): Promise<OnsetVerdict | null>
  encodeWav(rec: Recording): ArrayBuffer
  toRomaji(kana: string): string
}
