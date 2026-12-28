import { Worker } from 'node:worker_threads'
import { CancelledError, UserError } from '../errors'
import type { Convert } from '.'
import type { FromWorker } from './worker'
import workerPath from './worker?modulePath'

export const convertInWorker: Convert = (source, target, onProgress, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new CancelledError())
    const worker = new Worker(workerPath, { workerData: { source, target } })
    const stop = (): void => {
      void worker.terminate().finally(() => reject(new CancelledError()))
    }
    const end = (run: () => void): void => {
      signal.removeEventListener('abort', stop)
      run()
    }
    signal.addEventListener('abort', stop, { once: true })
    worker.on('message', (m: FromWorker) => {
      if ('progress' in m) onProgress(m.progress)
      else if ('facts' in m) end(() => resolve(m.facts))
      else end(() => reject(new UserError(m.error, m.detail)))
    })
    worker.on('error', (e) => end(() => reject((e as NodeJS.ErrnoException).code === 'ERR_WORKER_OUT_OF_MEMORY' ? new UserError('This dictionary is too big for the memory of this computer.') : e)))
    worker.on('exit', () => end(() => reject(new CancelledError())))
  })
