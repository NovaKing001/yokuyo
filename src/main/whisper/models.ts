import type { WhisperModelId } from '@shared/types'

export interface WhisperModel {
  id: WhisperModelId
  file: string
  /** as published with whisper.cpp; a download that differs is thrown away */
  sha1: string
  approxBytes: number
  /** name of the attention heads that whisper.cpp uses to time words */
  dtw: string
}
const HOST = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

export const MODELS: WhisperModel[] = [
  { id: 'small', file: 'ggml-small.bin', sha1: '55356645c2b361a969dfd0ef2c5a50d530afd8d5', approxBytes: 466 * 2 ** 20, dtw: 'small' },
  { id: 'turbo', file: 'ggml-large-v3-turbo-q5_0.bin', sha1: 'e050f7970618a659205450ad97eb95a18d69c9ee', approxBytes: 547 * 2 ** 20, dtw: 'large.v3.turbo' },
  { id: 'medium', file: 'ggml-medium.bin', sha1: 'fd9727b6e1217c2f614f9b698455c4ffd82463b4', approxBytes: 1.5 * 2 ** 30, dtw: 'medium' },
]
export const modelUrl = (m: WhisperModel): string => `${HOST}/${m.file}`
