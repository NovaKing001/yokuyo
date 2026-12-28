import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { UserError } from '../errors'

/** Mined cards arrive with their sound and picture inside, so an answer can be large. */
const MAX_ANSWER = 128 * 1024 * 1024
const PATH = '/ws'

interface Waiting { client: WebSocket; done: (value: unknown) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }
/** One browser with asbplayer in it. `methods` is what this version of asbplayer understands. */
interface Client { socket: WebSocket; methods: Set<string> }

/** An error that asbplayer itself reported. */
export class AsbplayerError extends Error {}

/**
 * Only a browser extension may connect. Any web page can try to open a socket to this computer, but the browser
 * always sends the page's own address along, and a page can't pass itself off as an extension.
 */
export function mayConnect(req: Pick<IncomingMessage, 'headers' | 'url'>): boolean {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '')
  return /^(chrome|moz)-extension:\/\/[\w-]+$/.test(req.headers.origin ?? '') && (host === '127.0.0.1' || host === 'localhost') && (req.url ?? '').split('?')[0] === PATH
}

/**
 * asbplayer can't be called from outside the browser. It connects to a small server on this computer and answers
 * what it is asked over that connection, so this is that server. The other side can't ask for anything: whatever is not
 * the answer to a question of ours is dropped.
 */
export class Link {
  private server?: Server
  private sockets?: WebSocketServer
  private clients: Client[] = []
  private waiting = new Map<string, Waiting>()
  constructor(private readonly changed: () => void) {}

  get connected(): boolean {
    return this.clients.length > 0
  }
  /** Whether a connected asbplayer knows this command. */
  knows(method: string): boolean {
    return this.clients.some((c) => c.methods.has(method))
  }

  async listen(port: number): Promise<void> {
    await this.close()
    const server = createServer((_req, res) => res.writeHead(404).end())
    const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_ANSWER })
    server.on('upgrade', (req, socket, head) => {
      if (!mayConnect(req)) return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      sockets.handleUpgrade(req, socket, head, (ws) => this.welcome(ws))
    })
    await new Promise<void>((ok, no) => {
      server.once('error', no)
      server.listen(port, '127.0.0.1', ok) // never reachable from other computers
    })
    server.on('error', (e) => console.error('asbplayer', e))
    this.server = server
    this.sockets = sockets
  }

  async close(): Promise<void> {
    const { server, sockets } = this
    this.server = this.sockets = undefined
    for (const ws of sockets?.clients ?? []) ws.terminate()
    if (server) await new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections() })
  }

  private welcome(socket: WebSocket): void {
    socket.on('error', () => socket.terminate())
    socket.on('message', (data, binary) => {
      if (binary) return
      const text = String(data)
      if (text === 'PING') return void socket.send('PONG')
      this.answer(socket, text)
    })
    socket.on('close', () => {
      const before = this.clients.length
      this.clients = this.clients.filter((c) => c.socket !== socket)
      for (const [id, w] of this.waiting) if (w.client === socket) this.settle(id, new UserError('The connection to asbplayer was lost. Is the browser still open?'))
      if (before !== this.clients.length) this.changed()
    })
    void this.meet(socket)
  }

  /** Asks what this asbplayer can do. Versions before 1.23 don't answer at all. */
  private async meet(socket: WebSocket): Promise<void> {
    let methods = new Set<string>()
    try {
      const doc = (await this.ask(socket, 'rpc.discover', {}, 5000)) as { methods?: { name?: unknown }[] } | null
      if (Array.isArray(doc?.methods)) methods = new Set(doc.methods.map((m) => String(m?.name)))
    } catch { /* an old version, or none at all */ }
    if (socket.readyState !== socket.OPEN) return
    this.clients.push({ socket, methods })
    this.changed()
  }

  private answer(socket: WebSocket, text: string): void {
    let msg: { id?: unknown; result?: unknown; error?: { message?: unknown } } | null
    try { msg = JSON.parse(text) } catch { return }
    const id = msg?.id
    if (!msg || typeof id !== 'string' || this.waiting.get(id)?.client !== socket) return
    if (msg.error) this.settle(id, new AsbplayerError(String(msg.error.message ?? 'Unknown error').slice(0, 300)))
    else if ('result' in msg) this.settle(id, undefined, msg.result)
  }

  private settle(id: string, error?: Error, value?: unknown): void {
    const w = this.waiting.get(id)
    if (!w) return
    this.waiting.delete(id)
    clearTimeout(w.timer)
    if (error) w.fail(error)
    else w.done(value)
  }

  private ask(client: WebSocket, method: string, params: object, ms: number): Promise<unknown> {
    return new Promise((done, fail) => {
      const id = randomUUID()
      const timer = setTimeout(() => this.settle(id, new UserError('asbplayer didn’t answer. Reload the page with the video and try again.')), ms)
      this.waiting.set(id, { client, done, fail, timer })
      client.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  /** Every connected browser answers; one that doesn't know the command, or fails, only counts when all do. */
  async askAll(method: string, params: object = {}, ms = 8000): Promise<{ client: WebSocket; value: unknown }[]> {
    const able = this.clients.filter((c) => c.methods.has(method))
    if (!able.length) throw new UserError(this.connected ? 'This version of asbplayer is too old for this. Update it in your browser.' : 'asbplayer isn’t connected.')
    const all = await Promise.allSettled(able.map(async ({ socket }) => ({ client: socket, value: await this.ask(socket, method, params, ms) })))
    const good = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    if (!good.length) throw (all[0] as PromiseRejectedResult).reason
    return good
  }

  askOne(client: WebSocket, method: string, params: object = {}, ms = 8000): Promise<unknown> {
    if (client.readyState !== client.OPEN) return Promise.reject(new UserError('The connection to asbplayer was lost. Is the browser still open?'))
    return this.ask(client, method, params, ms)
  }
}
