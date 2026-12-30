import { useEffect } from 'react'
import { create } from 'zustand'
import type { AutoPicture, PictureOrigin, WordPicture } from '@shared/types'
import { findPicture } from '@shared/pictures'
import { useApp } from '@/store/app'
import { shrink } from './shrink'

export interface PictureWord { word: string; kana: string }
const usePictures = create<{ all: WordPicture[] }>(() => ({ all: [] }))

/** Keeps the list up to date, for as long as the app is open. The pictures themselves are only read where they are shown. */
export function usePictureSync(): void {
  const on = useApp((s) => s.settings.wordPictures)
  useEffect(() => {
    if (!on) return usePictures.setState({ all: [] })
    const off = window.yokuyo.pictures.onChange((all) => usePictures.setState({ all }))
    window.yokuyo.pictures.list().then((all) => usePictures.setState({ all }), useApp.getState().fail)
    return off
  }, [on])
}
export const usePicture = (w: PictureWord): WordPicture | undefined => usePictures((s) => findPicture(s.all, w.word, w.kana))

/** What was found for words without a picture, by the word: null when nothing was. */
const useAuto = create<Record<string, AutoPicture | null>>(() => ({}))
/** A drawing for a word that has no picture of its own, undefined while it is looked for. `wanted`: false while it isn't known yet whether it needs one. */
export function useAutoPicture({ word }: PictureWord, wanted: boolean): AutoPicture | null | undefined {
  const on = useApp((s) => s.settings.wordPictures && s.settings.pictureAuto) && wanted
  const found = useAuto((s) => (Object.hasOwn(s, word) ? s[word] : undefined))
  useEffect(() => {
    // One that wasn't found is asked for again: the site may have been out of reach. What it did answer is kept (main/word-web.ts).
    if (!on || found) return
    let live = true
    window.yokuyo.pictures.auto(word).then((p) => { if (live) useAuto.setState({ [word]: p }) }, () => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word, on])
  return on ? found : null
}
export async function notThisPicture({ word }: PictureWord): Promise<void> {
  try {
    await window.yokuyo.pictures.notThis(word)
    useAuto.setState({ [word]: null })
    useApp.getState().toast(`${word} gets no picture by itself anymore`)
  } catch (e) { useApp.getState().fail(e) }
}

const undo = (had: WordPicture) => ({ label: 'Undo', run: () => void window.yokuyo.pictures.restore(had).catch(useApp.getState().fail) })
/** Gives the word this picture, in place of the one it has. False when that didn't work, which is said then. */
export async function givePicture(w: PictureWord, raw: { bytes: ArrayBuffer; type: string } | Blob, from?: PictureOrigin): Promise<boolean> {
  const { toast, fail } = useApp.getState()
  try {
    const had = findPicture(usePictures.getState().all, w.word, w.kana)
    await window.yokuyo.pictures.save(w.word, w.kana, await shrink(raw instanceof Blob ? raw : new Blob([raw.bytes], { type: raw.type })), from)
    toast(had ? `Changed the picture of ${w.word}` : `${w.word} has a picture now`, 'good', had && undo(had))
    return true
  } catch (e) { fail(e); return false }
}
export async function dropPicture(w: PictureWord, had: WordPicture): Promise<void> {
  try {
    await window.yokuyo.pictures.remove(w.word, w.kana)
    useApp.getState().toast(`Removed the picture of ${w.word}`, 'info', undo(had))
  } catch (e) { useApp.getState().fail(e) }
}

const imageOf = (d: DataTransfer | null): File | undefined => [...(d?.files ?? [])].find((f) => f.type.startsWith('image/'))
/** A picture dragged out of a browser often comes as its address only. */
function addressOf(d: DataTransfer | null): string | undefined {
  const html = d?.getData('text/html')
  const src = html ? new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src : ''
  const url = src || d?.getData('text/uri-list').split('\n').find((l) => l && !l.startsWith('#')) || ''
  return /^(https?:\/\/|data:image\/)/i.test(url) ? url : undefined
}
/** The words on the screen that take a picture, the one in front last. */
const takers: { word: PictureWord; box: () => Element | null; done?: () => void }[] = []
/** What is pasted, or dropped on `box`, becomes the picture of this word while it is shown. */
export function useTakesPictures(word: PictureWord | null, box: () => Element | null, done?: () => void): void {
  useEffect(() => {
    if (!word) return
    const t = { word, box, done }
    takers.push(t)
    return () => void takers.splice(takers.indexOf(t), 1)
  })
}
async function take(t: (typeof takers)[number], file: File | undefined, url: string | undefined): Promise<void> {
  try { if (await givePicture(t.word, file ?? (await window.yokuyo.pictures.fetch(url!)))) t.done?.() } catch (e) { useApp.getState().fail(e) }
}
/** False when it is no picture, or no word is there to take it. */
export function takeDrop(e: DragEvent): boolean {
  const t = takers.findLast((x) => e.target instanceof Node && x.box()?.contains(e.target))
  const file = imageOf(e.dataTransfer)
  const url = file ? undefined : addressOf(e.dataTransfer)
  if (!t || (!file && !url)) return false
  e.preventDefault()
  void take(t, file, url)
  return true
}
export function takePaste(e: ClipboardEvent): boolean {
  const t = takers.at(-1)
  const file = imageOf(e.clipboardData)
  if (!t || !file) return false
  e.preventDefault()
  void take(t, file, undefined)
  return true
}
