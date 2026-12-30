import { UserError, isCancelled } from '../errors'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
export const SITE = 'https://jimaku.cc'

export interface JimakuRawEntry { id: number; name: string; english_name?: string; japanese_name?: string; anilist_id?: number; tmdb_id?: string; flags?: { anime?: boolean; movie?: boolean; unverified?: boolean }; last_modified?: string }
export interface JimakuRawFile { url: string; name: string; size: number; last_modified?: string }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isEntry = (v: unknown): v is JimakuRawEntry => isObject(v) && Number.isInteger(v.id) && typeof v.name === 'string'
const isFile = (v: unknown): v is JimakuRawFile => isObject(v) && typeof v.name === 'string' && typeof v.url === 'string' && typeof v.size === 'number'

/** Calls to jimaku.cc, with messages a person can use. Allowed are 25 of them in a minute. */
export class JimakuClient {
  /** before this time Jimaku would only refuse */
  private until = 0
  constructor(private readonly fetch: Fetch, private readonly version: string) {}

  private async get(url: string, key: string | undefined, timeoutMs: number): Promise<Response> {
    const agent = `Yokuyo/${this.version}`
    const limit = AbortSignal.timeout(timeoutMs)
    try {
      // The key goes nowhere but to the address asked for: a redirect is an error.
      return await this.fetch(url, { redirect: 'error', signal: limit, headers: { 'User-Agent': agent, 'X-Client-Id': agent, ...(key ? { Authorization: key } : {}) } })
    } catch (e) {
      if (isCancelled(e) && !limit.aborted) throw e
      throw new UserError("Jimaku can't be reached. Check your internet connection and try again.", String(e))
    }
  }
  private async list<T>(path: string, key: string, is: (v: unknown) => v is T): Promise<T[]> {
    const wait = Math.ceil((this.until - Date.now()) / 1000)
    if (wait > 0) throw new UserError(slowDown(wait))
    const res = await this.get(`${SITE}/api${path}`, key, 20_000)
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined)
      if (res.status === 401 || res.status === 403) throw new UserError("Jimaku doesn't accept your API key. Copy it again from your account page on jimaku.cc.")
      if (res.status === 404) throw new UserError('Jimaku no longer has this title.')
      if (res.status === 429) {
        const sec = Math.min(120, Math.max(1, Math.ceil(Number(res.headers.get('x-ratelimit-reset-after')) || 10)))
        this.until = Date.now() + sec * 1000
        throw new UserError(slowDown(sec))
      }
      throw new UserError(`Jimaku reported a problem (${res.status}). Try again later.`)
    }
    const body: unknown = await res.json().catch(() => null)
    if (!Array.isArray(body)) throw new UserError("Jimaku sent an answer that Yokuyo can't read. Try again later.")
    return body.filter(is)
  }
  search(key: string, by: { query?: string; anilist?: number; tmdb?: string }, anime: boolean): Promise<JimakuRawEntry[]> {
    const q = new URLSearchParams({ anime: String(anime), ...(by.anilist ? { anilist_id: String(by.anilist) } : by.tmdb ? { tmdb_id: by.tmdb } : { query: by.query ?? '' }) })
    return this.list(`/entries/search?${q}`, key, isEntry)
  }
  files(key: string, entry: number, episode?: number): Promise<JimakuRawFile[]> {
    return this.list(`/entries/${entry}/files${episode === undefined ? '' : `?episode=${episode}`}`, key, isFile)
  }
  /** Files are open to everybody, so the key stays at home. */
  async download(file: JimakuRawFile, max: number): Promise<Uint8Array> {
    let url: URL | undefined
    try { url = new URL(file.url, SITE) } catch { /* told below */ }
    if (url?.origin !== SITE) throw new UserError("Jimaku sent an answer that Yokuyo can't read. Try again later.")
    if (file.size > max) throw new UserError('This file is too large to be subtitles.')
    const res = await this.get(url.href, undefined, 120_000)
    if (!res.ok || !res.body) throw new UserError(res.status === 404 ? 'Jimaku no longer has this file.' : `Jimaku reported a problem (${res.status}). Try again later.`)
    const parts: Uint8Array[] = []
    let size = 0
    try {
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length
        if (size > max) throw new UserError('This file is too large to be subtitles.')
        parts.push(part)
      }
    } catch (e) {
      if (e instanceof UserError) throw e
      throw new UserError("Jimaku can't be reached. Check your internet connection and try again.", String(e))
    }
    return Buffer.concat(parts)
  }
}
const slowDown = (sec: number): string => `Jimaku only takes a few questions a minute. Try again in ${sec === 1 ? 'a second' : `${sec} seconds`}.`
