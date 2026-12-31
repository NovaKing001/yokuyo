/** The longer side, in pixels: sharp across a wide pop-up, and still small on the disk. */
const MOST = 900

export function fitted(width: number, height: number, most = MOST): { width: number; height: number } {
  // An SVG can come without a size.
  if (!width || !height) return { width: most, height: most }
  const by = Math.min(1, most / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) }
}
/** Whether a drawing can stand on the page as it is. Black lines on nothing would be lost on a dark theme, so those get white behind them. */
export function standsAlone(rgba: Uint8ClampedArray): boolean {
  let clear = 0, solid = 0, dark = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) { clear++; continue }
    solid++
    if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) < 90) dark++
  }
  return clear > (clear + solid) * 0.01 && solid > 0 && dark < solid * 0.6
}
/** Whether a sign is drawn in black on nothing, so that its shape can be filled with the color of the text. */
export function onlyShape(rgba: Uint8ClampedArray): boolean {
  let clear = 0, solid = 0, dark = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) { clear++; continue }
    solid++
    if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) < 90) dark++
  }
  return clear > (clear + solid) * 0.01 && solid > 0 && dark > solid * 0.95
}
/** Asks one of the two about a picture on the page. One that can't be read counts as no. */
export function askImage(image: HTMLImageElement, ask: (rgba: Uint8ClampedArray) => boolean): boolean {
  try {
    const { width, height } = fitted(image.naturalWidth, image.naturalHeight, 96)
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width, height })
    const c = canvas.getContext('2d', { willReadFrequently: true })!
    c.drawImage(image, 0, 0, width, height)
    return ask(c.getImageData(0, 0, width, height).data)
  } catch { return false }
}
async function draw(source: CanvasImageSource, size: { width: number; height: number }): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, size)
  const c = canvas.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  c.drawImage(source, 0, 0, size.width, size.height)
  const alone = standsAlone(c.getImageData(0, 0, size.width, size.height).data)
  if (!alone) {
    // JPEG knows no see-through.
    c.globalCompositeOperation = 'destination-over'
    c.fillStyle = '#fff'
    c.fillRect(0, 0, size.width, size.height)
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, alone ? 'image/png' : 'image/jpeg', 0.87))
  if (!blob) throw new Error('This picture could not be saved.')
  return blob.arrayBuffer()
}
/** Any picture the window can show, as a small JPEG file, or a PNG file when it has no background. */
export async function shrink(file: Blob): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => { throw new Error('This isn’t a picture Yokuyo can open.') })
    return await draw(image, fitted(image.naturalWidth, image.naturalHeight))
  } finally { URL.revokeObjectURL(url) }
}
/** The picture that a video shows right now. */
export const frameOf = (video: HTMLVideoElement): Promise<ArrayBuffer> => draw(video, fitted(video.videoWidth, video.videoHeight))
/** The video on this page, once it has a picture. */
export const videoHere = (): HTMLVideoElement | null => { const v = document.querySelector<HTMLVideoElement>('video.media-el'); return v?.videoWidth && v.readyState >= 2 ? v : null }
