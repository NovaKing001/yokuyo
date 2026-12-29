import type { Settings } from './types'
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system', latencyMs: 0, strictness: 0.5, songMode: false, emulate: false, emulateHeight: 'auto', mode: 'shadow', hideText: false, playbackRate: 1, volume: 1, muted: false,
  guideVolume: 0.35, backing: false, livePitch: false, loopUntil: 'times', loopTimes: 20, loopMinutes: 3, loopPause: 0.5, loopFade: false, loopRamp: false, loopWeak: true, loopCheck: false, loopHide: false, loopNextDay: true, playlist: true, playlistRounds: 10, playlistRepeat: false, repeatOriginal: 1, countdown: true, countdownSec: 3, autoAdvance: false, correctPitch: false,
  liveFeedback: true, metronome: false, metronomeBeat: 'kana', metronomeSound: true, metronomeVolume: 0.5,
  showFurigana: true, showRomaji: false, showIpa: false, showAccent: true, showTranslation: true,
  saveTakes: true, dailyGoalLines: 20, wordSentences: true, asbplayer: false, asbplayerPort: 8766, onboarded: false, freeMemory: true, partsOff: [], whisperModel: 'small', whisperGpu: true, whisperPhrases: true, checkWords: true, voiceStyle: 10005,
  shortcuts: {},
  watchMode: true, watchPlay: 'through', watchBlur: false, watchSize: 1, watchList: true, popupDictionary: true, popupTrigger: 'hover', popupPause: true, jellyfin: false,
  bookDirection: 'vertical', bookFlow: 'pages', bookSize: 22, bookSpacing: 2.1, bookMargin: 0.5, bookFurigana: 'printed', bookStatuses: true, bookKnownAll: false,
  anki: { enabled: false, url: 'http://127.0.0.1:8765', deck: '', noteType: '', fieldMap: {}, tags: ['yokuyo'], wordCards: true, apiKey: '', duplicates: 'stop', waitForAnki: true, checkFirst: false, padBefore: 150, padAfter: 150 },
  knownWords: false, knownLook: 'line', knownAll: false, knownFromAnki: true, knownDeck: '', knownFields: {}, knownNames: {}, knownColors: {},
}
