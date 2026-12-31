import type JASSUB from 'jassub'
import { NO_SIGNS } from '@shared/defaults'
import type { DrawnSigns, MediaItem, SignTrack } from '@shared/types'
import japanese from '@fontsource/zen-maru-gothic/files/zen-maru-gothic-japanese-500-normal.woff2?url'
import latin from 'jassub/dist/default.woff2?url'

/** Which subtitles the signs come from: the learner's choice, else the translation, which is where they mostly are. */
export function pickSigns(item: MediaItem, tracks: SignTrack[]): SignTrack | undefined {
  if (item.signsSubtitleId === NO_SIGNS) return undefined
  const by = (id?: string) => tracks.find((t) => t.trackId === id)
  const lang = (id: string) => item.subtitles.find((t) => t.id === id)?.lang ?? ''
  return by(item.signsSubtitleId) ?? by(item.translationSubtitleId) ?? by(item.activeSubtitleId) ?? tracks.find((t) => lang(t.trackId).startsWith('en')) ?? tracks[0]
}

/** Draws them between the video and the subtitles, with libass. Its code and memory are only there while something is drawn. */
export class SignLayer {
  readonly box = document.createElement('div')
  private drawing: JASSUB | null = null
  private turn = 0
  constructor(private readonly media: HTMLVideoElement) { this.box.className = 'watch-signs' }

  async show(signs: DrawnSigns, offsetSec: number) {
    const turn = ++this.turn
    this.stop()
    const { default: Renderer } = await import('jassub')
    if (turn !== this.turn) return
    const canvas = document.createElement('canvas')
    this.box.append(canvas)
    const drawing = new Renderer({
      video: this.media, canvas, subContent: signs.ass, timeOffset: -offsetSec,
      // For characters that the wanted font doesn't have. The name is the one inside the file, or they come out as empty boxes. Nothing is ever fetched from the internet.
      fonts: [...signs.fonts, latin, japanese], defaultFont: 'Zen Maru Gothic Medium', queryFonts: false, libassMemoryLimit: 48, libassGlyphLimit: 1500, maxRenderHeight: 1440,
    })
    this.drawing = drawing
    await drawing.ready
    if (turn === this.turn) this.paint()
  }
  /** Also while the video stands still, when no new picture comes. */
  private paint() {
    const { videoWidth: width, videoHeight: height, currentTime } = this.media
    if (width) void this.drawing?.manualRender({ expectedDisplayTime: performance.now(), width, height, mediaTime: currentTime }, true)
  }
  move(offsetSec: number) {
    if (!this.drawing) return
    this.drawing.timeOffset = -offsetSec
    if (this.media.paused) this.paint()
  }
  private stop() {
    this.drawing?.destroy().catch(() => {})
    this.drawing = null
    this.box.replaceChildren()
  }
  clear() { this.turn++; this.stop() }
}
