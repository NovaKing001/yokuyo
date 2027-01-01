import type { CueWord, LineText, MoraTiming, PitchTrack, Reading, Recording, ScoreInput, SpokenTimes, TakeResult } from '@shared/types'
import type { DictWord, OpensAt, ScanWord, WordEntry, WordQuery } from '@shared/types'
import type { Melody } from './core/correct'
import type { PairKind, PairMeasure, SpokenMelody } from '@shared/types'
import type { OnsetTarget, OnsetVerdict } from './core/onset'
import type { SpokenInput } from './core/spoken'
import type { RawPitch } from './core/swiftf0'

/** What the page can ask a worker to do. */
export interface Jobs {
  /** text tools, the pitch model, or both */
  init: { args: { base: string; text: boolean; pitch: boolean }; result: void }
  scan: { args: { text: string; at: number; readings?: Reading[] }; result: ScanWord[] }
  chunk: { args: { url: string; start: number; end: number; total: number; fmin: number; fmax: number }; result: RawPitch }
  samples: { args: { samples: Float32Array; sampleRate: number }; result: PitchTrack }
  text: { args: { text: string; readings?: Reading[] }; result: LineText }
  /** how the word at a character can be read, the way in use first */
  readings: { args: { text: string; at: number; readings?: Reading[] }; result: string[] }
  /** samples and track begin and end with the line */
  hear: { args: { text: string; samples: Float32Array; track?: PitchTrack; words?: CueWord[]; kept?: Reading[] }; result: Reading[] }
  search: { args: WordQuery; result: DictWord[] }
  /** for each word whether `entry` would find it */
  opens: { args: { lines: LineText[] }; result: OpensAt[][][] }
  have: { args: { words: { surface: string; lemma?: string; reading?: string; pos?: string }[] }; result: boolean[] }
  clean: { args: { words: string[] }; result: (string | null)[] }
  kana: { args: { words: string[] }; result: [kana: string, word: string][] }
  entry: { args: { surface: string; lemma?: string; reading?: string; pos?: string }; result: WordEntry | null }
  pair: { args: { take: Recording; short: string[]; long: string[]; kind: PairKind }; result: PairMeasure | null }
  melody: { args: { take: Recording; kana: string[]; inside?: { line: LineText; from: number } }; result: SpokenMelody | null }
  onset: { args: { take: Recording; kana: string[]; at: number; target: OnsetTarget }; result: OnsetVerdict | null }
  correct: { args: { take: Recording; melody: Melody; rate: number }; result: Recording | null }
  align: { args: { line: LineText; track: PitchTrack; start: number; end: number; words?: CueWord[]; samples?: Float32Array }; result: MoraTiming[] }
  spoken: { args: SpokenInput; result: SpokenTimes }
  score: { args: ScoreInput; result: TakeResult }
}
export type JobName = keyof Jobs
export type Request = { [K in JobName]: { id: number; job: K; args: Jobs[K]['args'] } }[JobName]
export type Reply = { id: number; ok: true; result: unknown } | { id: number; ok: false; message: string }
