import { readFile, readdir } from 'node:fs/promises'
import type { AnkiSettings } from '@shared/types'
import { UserError } from './errors'

/** Anki can't be reached at the moment. `sure`: the request never arrived, so nothing can have come of it. */
export class AnkiAway extends UserError {
  constructor(message: string, readonly sure: boolean, detail?: string) {
    super(message, detail)
    this.name = 'AnkiAway'
  }
}

async function ankiIsRunning(): Promise<boolean | undefined> {
  if (process.platform !== 'linux') return undefined
  for (const pid of await readdir('/proc').catch(() => [])) {
    if (!/^\d+$/.test(pid)) continue
    const args = (await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).split('\0')
    if (args.slice(0, 3).some((a) => /(^|\/)(anki|aqt|anki\.bin)$/.test(a))) return true
  }
  return false
}

const refused = (e: unknown): boolean => {
  const cause = (e as { cause?: { code?: string; errors?: { code?: string }[] } }).cause
  return [cause?.code, ...(cause?.errors ?? []).map((x) => x.code)].some((c) => c === 'ECONNREFUSED' || c === 'ENOTFOUND')
}

/** For Anki's search box, where * and _ are wildcards. */
export const searchTerm = (key: string, value: string): string => `"${(key ? `${key}:` : '') + value.replace(/[\\"*_]/g, '\\$&')}"`

export type AnkiCall = <T>(action: string, params?: Record<string, unknown>) => Promise<T>

/** Talks to the AnkiConnect add-on, and says in plain words what went wrong. */
export const ankiConnect = (settings: () => AnkiSettings): AnkiCall => async <T>(action: string, params: Record<string, unknown> = {}): Promise<T> => {
  const { url, apiKey, deck, noteType } = settings()
  if (!/^https?:\/\//i.test(url)) throw new UserError('The AnkiConnect address in Settings should look like http://127.0.0.1:8765.')
  const stranger = `Something other than AnkiConnect is answering at ${url}. Check the address in Settings.`
  let body: { result?: T; error?: string | null }
  try {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, version: 6, params, ...(apiKey ? { key: apiKey } : {}) }), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
    body = (await res.json()) as typeof body
  } catch (e) {
    if (e instanceof SyntaxError) throw new UserError(stranger)
    if ((e as Error).name === 'TimeoutError') throw new AnkiAway("Anki isn't answering. It may be showing a dialog or syncing; look at its window and try again.", false)
    const sure = refused(e)
    const running = await ankiIsRunning()
    if (running) throw new AnkiAway('Anki is running, but AnkiConnect isn\'t answering. If Anki has just started, wait a moment. Otherwise install the add-on with code 2055492159 in Anki under Tools → Add-ons, then restart Anki.', sure, String(e))
    if (running === false) throw new AnkiAway("Anki isn't running. Start it and try again.", sure, String(e))
    throw new AnkiAway("Yokuyo can't reach Anki. Start Anki, and make sure the AnkiConnect add-on (code 2055492159) is installed.", sure, String(e))
  }
  if (typeof body !== 'object' || body === null || !('error' in body)) throw new UserError(stranger)
  const { error } = body
  if (!error) return body.result as T
  if (/collection is not available/i.test(error)) throw new AnkiAway('Anki is open but no profile is loaded. Choose your profile in Anki and try again.', true, error)
  const text = /duplicate/i.test(error) ? 'Anki already has a note with the same first field, so no card was added.'
    : /deck was not found/i.test(error) ? `Anki has no deck called “${deck}”. Choose another one in Settings.`
    : /model was not found/i.test(error) ? `Anki has no note type called “${(params.modelName as string) ?? noteType}”. Choose another one in Settings.`
    : /note was not found/i.test(error) ? 'This card is no longer in Anki.'
    : /empty/i.test(error) ? 'Anki refused the card because its first field would be empty. Check the field settings.'
    : /api key/i.test(error) ? (apiKey ? 'AnkiConnect doesn’t accept this API key. Copy it again from the add-on’s configuration in Anki.' : 'AnkiConnect asks for an API key. Copy it from the add-on’s configuration in Anki into Settings.')
    : `Anki reported a problem: ${error}`
  throw new UserError(text, error)
}
