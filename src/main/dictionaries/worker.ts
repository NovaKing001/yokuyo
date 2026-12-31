import { parentPort, workerData } from 'node:worker_threads'
import { errorDetail, plainMessage } from '../errors'
import { convertFile, type Converted } from './collection'

/** Adding a dictionary keeps a processor busy for a while, so it doesn't happen where the app answers its window. */
export type FromWorker = { progress: number; now?: string } | { done: Converted } | { error: string; detail?: string }

const { source, dir } = workerData as { source: string; dir: string }
const say = (m: FromWorker): void => parentPort!.postMessage(m)
let last = 0
convertFile(source, dir, (progress, now) => {
  if (Date.now() - last < 100) return
  last = Date.now()
  say({ progress, now })
}).then((done) => say({ done }), (e: unknown) => say({ error: plainMessage(e), detail: errorDetail(e) }))
