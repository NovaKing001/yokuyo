import { parentPort, workerData } from 'node:worker_threads'
import { errorDetail, plainMessage } from '../errors'
import { importDictionary, type DictionaryFacts } from './import'

/** Adding a dictionary keeps a processor busy for a while, so it doesn't happen where the app answers its window. */
export type FromWorker = { progress: number } | { facts: DictionaryFacts } | { error: string; detail?: string }

const { source, target } = workerData as { source: string; target: string }
const say = (m: FromWorker): void => parentPort!.postMessage(m)
let last = 0
importDictionary(source, target, (progress) => {
  if (Date.now() - last < 100) return
  last = Date.now()
  say({ progress })
}).then((facts) => say({ facts }), (e: unknown) => say({ error: plainMessage(e), detail: errorDetail(e) }))
