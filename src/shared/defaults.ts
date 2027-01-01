import { POPUP_LOOK } from './popup'
import type { Settings } from './types'
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system', latencyMs: 0, strictness: 0.5, songMode: false, emulate: false, emulateHeight: 'auto', mode: 'shadow', hideText: false, playbackRate: 1, volume: 1, muted: false,
  guideVolume: 0.35, backing: false, livePitch: false, loopUntil: 'times', loopTimes: 20, loopMinutes: 3, loopPause: 0.5, loopFade: false, loopRamp: false, loopWeak: true, loopCheck: false, loopHide: false, loopNextDay: true, playlist: true, playlistRounds: 10, playlistRepeat: false, repeatOriginal: 1, countdown: false, countdownSec: 3, autoAdvance: false, correctPitch: false,
  liveFeedback: true, metronome: false, metronomeBeat: 'kana', metronomeSound: true, metronomeVolume: 0.5,
  showFurigana: true, watchFurigana: true, furiganaByStatus: false, furiganaLevels: [0, 1, 2, 3, -1], furiganaPlain: false, furiganaWords: {}, showRomaji: false, showIpa: false, hearReadings: true, showAccent: true, showTranslation: true,
  saveTakes: true, dailyGoalLines: 20, wordSentences: true, asbplayer: false, asbplayerPort: 8766, onboarded: false, freeMemory: true, checkUpdates: true, partsOff: [], whisperModel: 'small', whisperGpu: true, whisperPhrases: true, checkWords: true, voiceStyle: 10005,
  shortcuts: {},
  watchMode: true, watchPlay: 'through', watchBlur: false, watchHoverPause: true, watchEndCards: true, watchStop: false, watchStopLevels: [0, 1], watchStopWords: 1, watchStopOpen: false, watchSize: 1, watchList: true, watchSigns: 'all', watchSpoken: false, watchSpokenJellyfin: true, hoverWord: false, popupDictionary: true, popupTrigger: 'hover', popupInside: false, popupPause: true, popupAutoClose: false, popupCloseSec: 2, ...POPUP_LOOK, popupOneDict: true, wordPictures: true, pictureSize: 'small', pictureSuffix: '', pictureOnCards: true, pictureAuto: false, wordRecordings: false, jellyfin: false, jimakuAuto: false,
  cardLevels: [0], cardAlone: false, cardDictionary: '', cardPicture: 'both', cardStatus: 0, cardRise: true,
  bookDirection: 'vertical', bookFlow: 'pages', bookSize: 22, bookSpacing: 2.1, bookMargin: 0.5, bookFurigana: 'printed', bookKeepPrinted: true, bookStatuses: true, bookKnownAll: false,
  bookPage: 'full', bookWords: 100, bookPhrases: 5, bookSentences: 3, bookParagraphs: 1, bookWhole: true,
  bookFont: 'round', bookFontName: '', bookBold: false, bookLetters: 0, bookRuby: 0.48, bookParaSpace: 0, bookIndent: true, bookLine: 46, bookTheme: '', bookFoot: 'book', bookFade: true, bookCss: '',
  anki: { enabled: false, url: 'http://127.0.0.1:8765', deck: '', noteType: '', fields: {}, boldPicked: true, tags: ['yokuyo'], wordCards: true, apiKey: '', duplicates: 'stop', waitForAnki: true, checkFirst: false, showCards: true, padBefore: 150, padAfter: 150 },
  knownWords: false, knownSkipMissing: false, knownSkipCries: true, knownParents: true, knownLook: 'line', knownAll: false, knownInList: true, knownFromAnki: true, knownDeck: '', knownFields: {}, knownNames: {}, knownColors: {}, spokenColor: '',
}

/** Chosen in place of subtitles when a video should show no signs and songs. The ids of subtitles are hex, so none can be this. */
export const NO_SIGNS = 'none'
