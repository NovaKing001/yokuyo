import type { WebSocket } from 'ws'
import type { AsbLine, AsbMined, AsbPosition, AsbStatus, AsbTaken, AsbVideo, MediaSource } from '@shared/types'
import { UserError, plainMessage } from '../errors'
import type { Collector } from './collect'
import { isAt, linesOf, momentFor, readCard, readCues, type Card, type Line, type RawCue } from './lines'
import { AsbplayerError, Link } from './link'

const NEEDED = ['get-bound-media', 'get-subtitles', 'mine-subtitle', 'get-mining-history', 'seek-timestamp']
/** asbplayer keeps only the last 25 cards or so. With one id for all, Yokuyo takes up a single place among the learner's own. */
const CARD = 'b3a1c9d4-7e52-4f0a-9c1d-5a6b0c7e4f21'
const NO_ANKI = 0 // asbplayer's "None": the line is only put into its own mining history
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const list = (v: unknown, key: string): unknown[] => {
  const a = (v as Record<string, unknown> | null)?.[key]
  return Array.isArray(a) ? a : []
}

interface Video extends AsbVideo { client: WebSocket; /** the remote id */ media: string; key: string }

/** Names that say which site it is and not what is being watched. */
const SITE = /^(netflix|youtube|prime video|amazon prime video|disney\+?|hulu|crunchyroll|abema|tver|u-next|animelon|bilibili|video|watch)$/i
export function nameOf(title: string, file: string): string {
  const plain = title.replace(/^\(\d+\)\s*/, '').replace(/\s+[-|–]\s+(YouTube|Netflix)$/i, '').trim()
  const stem = file.replace(/\.(srt|ass|ssa|vtt|sup|nfvtt|ytxml|ytsrv3|dfxp|ttml2|bbjson)$/i, '').trim()
  return ((!plain || SITE.test(plain)) && stem ? stem : plain || stem || 'Video').slice(0, 300)
}

/** Lines from videos that are being watched in the browser with asbplayer. */
export class Asbplayer {
  private readonly link: Link
  private on = false
  private port = 0
  private error?: string
  private turn: Promise<void> = Promise.resolve()
  private taking = false
  private videosSeen = new Map<string, Video>()
  /** subtitles that were asked for last, by video */
  private cues = new Map<string, RawCue[]>()

  constructor(private readonly collector: Collector, private readonly changed: (s: AsbStatus) => void) {
    this.link = new Link(() => this.changed(this.status()))
  }

  /** Follows the settings; calls that overlap are done one after the other. */
  apply(on: boolean, port: number): Promise<void> {
    this.turn = this.turn.then(async () => {
      if (on === this.on && port === this.port && !this.error) return
      this.on = on
      this.port = port
      this.error = undefined
      try {
        if (on) await this.link.listen(port)
        else await this.link.close()
      } catch (e) {
        this.error = (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
          ? `Another program is already using port ${port}. That is often the asbplayer add-on for Anki, or asbplayer’s own WebSocket server. Close it, or choose another port here and in asbplayer.`
          : plainMessage(e)
      }
      this.changed(this.status())
    })
    return this.turn
  }

  close = (): Promise<void> => this.link.close()

  status(): AsbStatus {
    const { connected } = this.link
    return {
      on: this.on, connected, address: `ws://127.0.0.1:${this.port}/ws`,
      ...(this.error ? { error: this.error } : {}),
      ...(connected && NEEDED.some((m) => !this.link.knows(m)) ? { old: true } : {}),
      ...(this.link.knows('get-playback-state') ? { follows: true } : {}),
    }
  }

  async videos(): Promise<AsbVideo[]> {
    const answers = await this.link.askAll('get-bound-media')
    const found: Video[] = []
    for (const { client, value } of answers) {
      for (const v of list(value, 'media').slice(0, 100)) {
        const m = v as { id?: unknown; type?: unknown; title?: unknown; active?: unknown; loadedSubtitles?: { fileName?: unknown }[] }
        // A file that is open in asbplayer's own player can be opened in Yokuyo itself, and says nothing about its position.
        if (typeof m?.id !== 'string' || m.type !== 'streaming') continue
        const files = Array.isArray(m.loadedSubtitles) ? m.loadedSubtitles.map((s) => String(s?.fileName ?? '')) : []
        const title = String(m.title ?? '').slice(0, 500)
        found.push({ id: m.id, media: m.id, title: nameOf(title, files[0] ?? ''), active: m.active === true, subtitles: files.length > 0, client, key: `${title.replace(/^\(\d+\)\s*/, '')}\n${files[0] ?? ''}` })
      }
    }
    found.sort((a, b) => Number(b.active) - Number(a.active) || Number(b.subtitles) - Number(a.subtitles))
    this.videosSeen = new Map(found.map((v) => [v.id, v]))
    return found.map(({ id, title, active, subtitles }) => ({ id, title, active, subtitles }))
  }

  private async video(id: string): Promise<Video> {
    if (!this.videosSeen.has(id)) await this.videos()
    const v = this.videosSeen.get(id)
    if (!v) throw new UserError('This video isn’t open in the browser any more.')
    return v
  }

  async lines(id: string): Promise<AsbLine[]> {
    const v = await this.video(id)
    const cues = readCues(list(await this.link.askOne(v.client, 'get-subtitles', { mediaId: v.media }), 'subtitles'))
    this.cues.set(id, cues)
    const have = await this.collector.collected(this.source(v))
    return linesOf(cues).lines.map(({ key, text, start, end, translation }) => ({ key, text, start: start / 1000, end: end / 1000, ...(translation ? { translation } : {}), ...(have.has(key) ? { taken: true } : {}) }))
  }

  private source = (v: Video): Extract<MediaSource, { type: 'asbplayer' }> => ({ type: 'asbplayer', key: v.key })

  async position(id: string): Promise<AsbPosition | null> {
    const v = await this.video(id)
    if (!this.link.knows('get-playback-state')) return null
    const { playbackState: p } = ((await this.link.askOne(v.client, 'get-playback-state', { mediaId: v.media }, 4000)) ?? {}) as { playbackState?: Record<string, unknown> }
    if (!p || typeof p.currentTimeMs !== 'number') return null
    return { sec: p.currentTimeMs / 1000, paused: p.paused === true, revision: Number(p.subtitlesRevision) || 0 }
  }

  /** Lets asbplayer play the line and record it, and puts it into the library. */
  async take(id: string, key: string, again = false): Promise<AsbTaken> {
    const v = await this.video(id)
    if (!this.cues.has(id)) await this.lines(id)
    const cues = this.cues.get(id)!
    const line = linesOf(cues).lines.find((l) => l.key === key)
    if (!line) throw new UserError('The subtitles of this video have changed. Try the line again.')
    const known = again ? null : await this.collector.find(this.source(v), key)
    if (known) return known
    if (this.taking) throw new UserError('Another line is still being recorded.')
    this.taking = true
    try {
      await this.goTo(v, cues, line)
      const card = await this.mine(v, line)
      return await this.collector.add({ source: this.source(v), title: v.title, line, card })
    } catch (e) {
      throw e instanceof AsbplayerError ? new UserError(`asbplayer reported a problem: ${e.message}`) : e
    } finally {
      this.taking = false
    }
  }

  private async goTo(v: Video, cues: RawCue[], line: Line): Promise<void> {
    const now = await this.position(v.id)
    if (now?.paused && isAt(cues, line, now.sec * 1000)) return
    await this.link.askOne(v.client, 'seek-timestamp', { timestamp: momentFor(cues, line) / 1000, mediaId: v.media })
    if (!now) return sleep(700)
    // a stream may have to load first; asbplayer would record whatever line is there until then
    for (let tries = 0; tries < 40; tries++) {
      await sleep(100)
      const at = await this.position(v.id)
      if (at && isAt(cues, line, at.sec * 1000)) return
      if (at && !at.paused && at.sec * 1000 > line.end) await this.link.askOne(v.client, 'seek-timestamp', { timestamp: momentFor(cues, line) / 1000, mediaId: v.media })
    }
    throw new UserError('The video didn’t go to this line. Is it still loading, or is an ad playing?')
  }

  /** asbplayer's picture shows whichever tab is in front. When that isn't the video, it would be of something else, perhaps private. */
  private inFront = async (v: Video): Promise<boolean> => (await this.videos()).some((x) => x.id === v.id && x.active)

  private async mine(v: Video, line: Line): Promise<Card> {
    const fetch = async (): Promise<Card | undefined> =>
      list(await this.link.askOne(v.client, 'get-mining-history', { limit: 1, filter: { cardIds: [CARD] } }, 15_000), 'cards').map(readCard).find((c) => c?.id === CARD) ?? undefined
    const print = (c?: Card): string => JSON.stringify([c?.subtitle, c?.audio])
    const before = print(await fetch())
    const picture = await this.inFront(v)
    const { published } = ((await this.link.askOne(v.client, 'mine-subtitle', {
      fields: {}, postMineAction: NO_ANKI, mediaId: v.media, asbplayerCardId: CARD, forceCapture: picture ? ['audio', 'image'] : ['audio'],
    })) ?? {}) as { published?: boolean }
    if (!published) throw new UserError('asbplayer has no subtitles for this video any more. Load them there and try again.')
    // the line plays in real time, perhaps at half the speed
    const until = Date.now() + (line.end - line.start) * 2 + 10_000
    while (Date.now() < until) {
      await sleep(400)
      const found = await fetch()
      if (found && print(found) !== before) return picture && (await this.inFront(v)) ? found : { ...found, image: undefined }
    }
    // the same trouble twice in a row looks like no answer
    const last = await fetch()
    if (last?.audio?.error) return last
    throw new UserError('No recording came back from asbplayer. If your browser shows “Enable audio recording”, click the asbplayer button at the top right of the browser, then try again.')
  }

  /** What was mined in asbplayer itself, newest first. */
  async mined(): Promise<AsbMined[]> {
    const answers = await this.link.askAll('get-mining-history', { limit: 13 }, 20_000)
    const have = await this.collector.collected(MINED)
    return answers.flatMap(({ value }) => list(value, 'cards').map(readCard).reverse())
      .filter((c): c is Card => !!c?.audio?.base64 && !!c.subtitle.text && c.id !== CARD)
      .map((c) => ({ id: c.id, text: c.subtitle.text, ...(site(c.url) ? { site: site(c.url) } : {}), ...(have.has(c.id) ? { taken: true } : {}) }))
  }

  async takeMined(id: string): Promise<AsbTaken> {
    const known = await this.collector.find(MINED, id)
    if (known) return known
    const answers = await this.link.askAll('get-mining-history', { limit: 1, filter: { cardIds: [String(id)] } }, 20_000)
    const card = answers.flatMap(({ value }) => list(value, 'cards').map(readCard)).find((c) => c?.id === id)
    if (!card) throw new UserError('This line is no longer in asbplayer’s mining history.')
    const { text, start, end } = card.subtitle
    return this.collector.add({ source: MINED, title: 'Mined in asbplayer', line: { key: id, text, start, end }, card })
  }
}

const MINED = { type: 'asbplayer' as const, key: 'mined' }
function site(url?: string): string | undefined {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') || undefined : undefined } catch { return undefined }
}
