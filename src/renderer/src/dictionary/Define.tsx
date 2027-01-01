import { useState } from 'react'
import { Button, Dialog } from '@/components/ui'
import { mainKey } from '@/lib/system'
import { useApp } from '@/store/app'

export interface Written { word: string; kana: string; /** what the learner wrote before */ had?: { kana: string; text: string } }

/** Writes a definition of the learner's own. It then counts as an entry everywhere. */
export function DefineDialog({ word, kana, had, onClose }: Written & { onClose: () => void }) {
  const [reading, setReading] = useState(had ? had.kana : kana)
  const [text, setText] = useState(had?.text ?? '')
  const [busy, setBusy] = useState(false)
  const { toast, fail } = useApp.getState()
  const save = async (next: string) => {
    if (busy) return
    setBusy(true)
    try {
      await window.yokuyo.dictionaries.define(word, reading, next, had?.kana)
      toast(next ? `Saved your definition of ${word}` : `Removed your definition of ${word}`, next ? 'good' : 'info')
      onClose()
    } catch (e) { fail(e); setBusy(false) }
  }
  const ready = !!text.trim() && !busy
  return (
    <Dialog title={had ? 'Change your definition' : 'Write a definition'} onClose={onClose} className="define" footer={
      <>
        {had && <Button variant="plain" disabled={busy} onClick={() => void save('')}>Remove it</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="solid" disabled={!ready} onClick={() => void save(text.trim())}>Save</Button>
      </>
    }>
      <p className="define-word" lang="ja">{word}</p>
      <label className="field"><span className="field-label">What it means</span>
        <textarea data-autofocus rows={4} maxLength={10_000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready) void save(text.trim()) } }} /></label>
      <label className="field"><span className="field-label">Reading in kana, if you like</span>
        <input type="text" lang="ja" maxLength={100} spellCheck={false} autoComplete="off" value={reading} onChange={(e) => setReading(e.target.value)} /></label>
      <p className="quiet">It shows up wherever the word is looked up, also in the dictionary and on Anki cards. {mainKey()}Enter saves it.</p>
    </Dialog>
  )
}
