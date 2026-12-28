/** Gives a video something to play: a file, or a stream that a server converts while it plays. */

/** A stream comes in pieces, and only a little of it is kept in memory. */
const STREAM = { enableWorker: false, maxBufferLength: 20, maxMaxBufferLength: 40, maxBufferSize: 30e6, backBufferLength: 15, fragLoadingMaxRetry: 3 }

/** Returns what lets go of it again. `at`: where it will start, in seconds */
export function attach(media: HTMLMediaElement, url: string, { at = 0, onFail }: { at?: number; onFail: (text: string) => void }): () => void {
  if (!/\.m3u8(\?|$)/.test(url)) {
    media.src = url
    return () => {}
  }
  let gone = false
  let stop = () => {}
  // Few people need this, so it is only loaded for a stream.
  import('hls.js/light').then(({ default: Hls }) => {
    if (gone) return
    const hls = new Hls({ ...STREAM, startPosition: at || -1 })
    let rescued = 0
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (!data.fatal) return
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && rescued++ < 2) return hls.recoverMediaError()
      void whyNot(url).then((text) => { if (!gone) onFail(text ?? 'The stream from the server broke off. Go back and open it again.') })
    })
    hls.loadSource(url)
    hls.attachMedia(media)
    stop = () => hls.destroy()
  }, () => onFail('This video could not be opened.'))
  return () => { gone = true; stop() }
}

/** What the server says about a video that doesn't play; null when it answers as it should. */
export async function whyNot(url: string): Promise<string | null> {
  if (!url.startsWith('media://jellyfin/')) return null
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' } })
    return res.ok ? null : await res.text()
  } catch { return null }
}
