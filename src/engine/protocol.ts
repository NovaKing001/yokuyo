import type { LineText, PitchTrack, ScoreInput, TakeResult } from '@shared/types'
import type { RawPitch } from './core/swiftf0'

/** What the page can ask a worker to do. */
export interface Jobs {
  /** text tools and model for the main worker, the model alone for helpers */
  init: { args: { base: string; text: boolean }; result: void }
  chunk: { args: { url: string; start: number; end: number; total: number; fmin: number; fmax: number }; result: RawPitch }
  samples: { args: { samples: Float32Array; sampleRate: number }; result: PitchTrack }
  text: { args: { text: string }; result: LineText }
  score: { args: ScoreInput; result: TakeResult }
}
export type JobName = keyof Jobs
export type Request = { [K in JobName]: { id: number; job: K; args: Jobs[K]['args'] } }[JobName]
export type Reply = { id: number; ok: true; result: unknown } | { id: number; ok: false; message: string }
