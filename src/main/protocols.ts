import { net, protocol, type Session } from 'electron'
import { open, readFile } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import { plainMessage } from './errors'
import { mimeType } from './mime'
import { parseRange } from './range'

export const APP_URL = 'app://yokuyo/index.html'

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true } },
    { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  ])
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' media: data: blob:",
  "media-src 'self' media: data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' media: data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ')

const plain = (status: number, text: string, headers: Record<string, string> = {}): Response =>
  // A file that is missing now may be back a moment later.
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers } })

/** The interface itself, in production. */
export function serveApp(root: string): void {
  const top = normalize(root + sep)
  protocol.handle('app', async (req) => {
    const url = new URL(req.url)
    if (url.hostname !== 'yokuyo') return plain(404, 'Not found')
    let path: string
    try {
      path = normalize(join(top, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)))
    } catch {
      return plain(400, 'Bad address')
    }
    if (!path.startsWith(top) || path.includes('\0')) return plain(403, 'Not allowed')
    try {
      const body = await readFile(path) // fs reads inside app.asar, net.fetch would add its own headers
      const type = mimeType(path)
      return new Response(new Uint8Array(body), {
        headers: {
          'Content-Type': type,
          'Content-Length': String(body.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-cache',
          ...(type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {}),
        },
      })
    } catch {
      return plain(404, 'Not found')
    }
  })
}

const CHUNK = 256 * 1024

/** The file is read only as fast as the player asks, and closed as soon as it stops asking. */
async function fileBody(path: string, start: number, end: number, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const file = await open(path, 'r')
  let at = start
  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    void file.close().catch(() => undefined)
  }
  signal.addEventListener('abort', close, { once: true })
  return new ReadableStream<Uint8Array>(
    {
      async pull(ctl) {
        if (closed) return ctl.close()
        try {
          const want = Math.min(CHUNK, end - at + 1)
          const { bytesRead, buffer } = await file.read(new Uint8Array(want), 0, want, at)
          at += bytesRead
          if (bytesRead) ctl.enqueue(buffer.subarray(0, bytesRead))
          if (at > end || !bytesRead) {
            close()
            ctl.close()
          }
        } catch (e) {
          if (closed) return ctl.close()
          close()
          ctl.error(e)
        }
      },
      cancel: close,
    },
    { highWaterMark: 1 },
  )
}

export interface MediaFiles {
  item(id: string, name: string): string | undefined
  take(id: string): string | undefined
  /** a picture inside a dictionary the learner has added */
  picture(id: string, path: string): { type: string; bytes: Uint8Array } | null
  /** a picture of a book */
  book(id: string, name: string): { type: string; path: string } | null
  /** the picture of a word */
  wordPicture(file: string): string | undefined
  /** a font for the signs in a video */
  font(id: string): string | undefined
  /** pictures and videos on the learner's Jellyfin server */
  jellyfin(parts: string[], query: string, range: string | null, signal: AbortSignal, head: boolean): Promise<Response>
}

async function bookPicture(files: MediaFiles, id: string, name: string): Promise<{ type: string; bytes: Uint8Array } | null> {
  const p = files.book(id, name)
  const bytes = p && (await readFile(p.path).catch(() => null))
  return bytes && { type: p.type, bytes }
}

/** media://item/<id>/<name>, media://take/<id>.wav, media://dict/<id>/<path>, media://book/<id>/<name> media://picture/<file> and media://font/<id>, for known ids only. */
export function serveMedia(files: MediaFiles): void {
  protocol.handle('media', async (req) => {
    // the player asks from app:// or, in development, from the dev server; web pages can't reach this scheme
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges', 'Cross-Origin-Resource-Policy': 'cross-origin' }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Allow-Methods': 'GET, HEAD' } })
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'Not allowed', cors)

    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)
    if ((url.hostname === 'dict' || url.hostname === 'book') && parts.length === 2) {
      let name = ''
      try { name = decodeURIComponent(parts[1]) } catch { /* no such picture */ }
      const p = !name ? null : url.hostname === 'dict' ? files.picture(parts[0], name) : await bookPicture(files, parts[0], name)
      if (!p) return plain(404, 'Not found', cors)
      // An SVG from a dictionary or a book must stay a picture, even if somebody managed to open it by itself.
      const headers = { ...cors, 'Content-Type': p.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
      return new Response(req.method === 'HEAD' ? null : new Uint8Array(p.bytes), { headers })
    }
    if (url.hostname === 'jellyfin') {
      try {
        const res = await files.jellyfin(parts, url.search, req.headers.get('range'), req.signal, req.method === 'HEAD')
        return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), ...cors } })
      } catch (e) {
        return plain(502, plainMessage(e), cors)
      }
    }
    const path =
      url.hostname === 'item' && parts.length === 2
        ? files.item(parts[0], parts[1])
        : url.hostname === 'take' && parts.length === 1 && parts[0].endsWith('.wav')
          ? files.take(parts[0].slice(0, -4))
          : url.hostname === 'picture' && parts.length === 1
            ? files.wordPicture(parts[0])
          : url.hostname === 'font' && parts.length === 1
            ? files.font(parts[0])
            : undefined
    if (!path) return plain(404, 'Not found', cors)

    let size: number
    try {
      const f = await open(path, 'r')
      const s = await f.stat().finally(() => f.close())
      if (!s.isFile()) return plain(404, 'Not found', cors)
      size = s.size
    } catch {
      return plain(404, 'Not found', cors)
    }
    const range = parseRange(req.headers.get('range'), size)
    if (range === null) return plain(416, 'Outside the file', { ...cors, 'Content-Range': `bytes */${size}` })
    const start = range?.start ?? 0
    const end = range?.end ?? size - 1
    const length = Math.max(0, end - start + 1)
    const headers = {
      ...cors,
      'Content-Type': mimeType(path),
      'Content-Length': String(length),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    }
    const body = req.method === 'HEAD' || !length ? null : await fileBody(path, start, end, req.signal)
    return new Response(body, { status: range ? 206 : 200, headers })
  })
}

/** The dev server sends no policy, and hot reload needs a looser one. */
export function devPolicy(session: Session, devUrl: string): void {
  const origin = new URL(devUrl).origin
  const ws = origin.replace(/^http/, 'ws')
  const policy = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline' 'unsafe-eval'").replace("connect-src 'self'", `connect-src 'self' ${origin} ${ws}`)
  session.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, (details, done) => {
    done({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [policy] } })
  })
}

/** Fetches a small picture and turns it into a data: URL. */
export async function inlineImage(url: string): Promise<string | undefined> {
  try {
    if (!/^https?:\/\//i.test(url)) return undefined
    const res = await net.fetch(url, { signal: AbortSignal.timeout(6000) })
    const type = res.headers.get('content-type')?.split(';')[0] ?? ''
    if (!res.ok || !/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) return undefined
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length && bytes.length < 4e6 ? `data:${type};base64,${bytes.toString('base64')}` : undefined
  } catch {
    return undefined
  }
}
