/** The longer side, in pixels: sharp across a wide pop-up, and still small on the disk. */
const MOST = 900

export function fitted(width: number, height: number, most = MOST): { width: number; height: number } {
  // An SVG can come without a size.
  if (!width || !height) return { width: most, height: most }
  const by = Math.min(1, most / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) }
}
async function draw(source: CanvasImageSource, size: { width: number; height: number }): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, size)
  const c = canvas.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  // JPEG knows no see-through, and black lines on nothing would be lost.
  c.fillStyle = '#fff'
  c.fillRect(0, 0, size.width, size.height)
  c.drawImage(source, 0, 0, size.width, size.height)
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.87))
  if (!blob) throw new Error('This picture could not be saved.')
  return blob.arrayBuffer()
}
/** Any picture the window can show, as a small JPEG file. */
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
