import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Trash2, Mic } from 'lucide-react'
import type { LineText, MediaItem, TextToken, VoiceSentence } from '@shared/types'
import { MAX_TEXT, VOICES, saidPhrase, voiceName, voiceStyle } from '@shared/voices'
import { asSaid } from '@engine/text/said'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton, Select } from '@/components/ui'
import { ago, message, plural } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { disputes, writeInKana, type Dispute } from '@/lib/disagree'
import { isHigh } from '@/lib/lessons'
import { engine } from '@/lib/engine'
import { moraPatterns, wordPatterns } from '@/lib/patterns'
import { useApp } from '@/store/app'
import { VoiceSetup } from './VoiceSetup'

/** Accents that were moved by hand stay with their words when something else in the text changes. */
export function keepAccents(before: VoiceSentence[], accents: number[][], now: VoiceSentence[]): number[][] {
  const moved = new Map<string, number[]>()
  before.forEach((s, i) => s.phrases.forEach((p, k) => {
    const key = p.morae.join('')
    moved.set(key, [...(moved.get(key) ?? []), accents[i]?.[k] === p.accent ? -1 : accents[i]?.[k] ?? -1])
  }))
  return now.map((s) => s.phrases.map((p) => {
    const mine = moved.get(p.morae.join(''))?.shift() ?? -1
    return mine < 0 ? p.accent : mine
  }))
}

const IDEAS = ['今日はいい天気ですね。', 'すみません、トイレはどこですか？', '週末に友達と映画を見に行きました。']

/** The reading of the voice. A click on a kana puts the fall right after it; another click on the same one takes it away. */
function Reading({ sentences, accents, onChange, onWrite }: { sentences: VoiceSentence[]; accents: number[][]; onChange: (a: number[][]) => void; /** another way to write a word */ onWrite: (sentence: number, line: LineText, token: number, kana: string) => void }) {
  // the words come from the dictionary, their accents from the voice
  const [texts, setTexts] = useState<Map<string, LineText>>(new Map())
  useEffect(() => {
    let live = true
    Promise.all(sentences.map(async (s) => [s.text, await engine.analyzeText(s.text)] as const)).then((all) => { if (live) setTexts(new Map(all)) }, () => {})
    return () => { live = false }
  }, [sentences])
  const lines = useMemo(() => sentences.map((s, si) => {
    const text = texts.get(s.text)
    if (!text) return null
    const line = asSaid(text, s.phrases.flatMap((p, pi) => saidPhrase(p.morae, accents[si][pi])))
    const words = wordPatterns(line)
    return { text, line, words, colors: moraPatterns(line, words) }
  }), [sentences, accents, texts])
  const [doubts, setDoubts] = useState<{ of: typeof lines; found: Dispute[][] } | null>(null)
  useEffect(() => {
    let live = true
    const look = (t: TextToken, reading: string) => engine.wordEntry({ surface: t.surface, lemma: t.dictionaryForm, reading, pos: t.pos })
    Promise.all(lines.map((l, si) => (l ? disputes(l.text, l.line, sentences[si].phrases, accents[si], look) : []))).then((found) => { if (live) setDoubts({ of: lines, found }) }, () => {})
    return () => { live = false }
  }, [lines, sentences, accents])
  const move = (s: number, p: number, i: number) => {
    const n = sentences[s].phrases[p].morae.length
    const to = accents[s][p] === i + 1 ? n : i + 1
    onChange(accents.map((x, a) => (a === s ? x.map((y, b) => (b === p ? to : y)) : x)))
  }
  return (
    <div className="reading" lang="ja">
      {sentences.map((s, si) => (
        <div key={si}>
        <p>
          {s.phrases.map((ph, pi) => {
            const n = ph.morae.length
            const at = s.phrases.slice(0, pi).reduce((sum, p) => sum + p.morae.length, 0)
            const accent = accents[si][pi]
            return (
              <span key={pi} className={`reading-phrase ${ph.pause ? 'has-pause' : ''}`}>
                {ph.morae.map((k, i) => {
                  const falls = accent === i + 1 && accent < n
                  return <button key={i} type="button" className={`${isHigh(accent, i) ? 'hi' : ''} ${falls ? 'drop' : ''} pat-${lines[si]?.colors[at + i] ?? 'none'}`} aria-pressed={falls} aria-label={`${k}, ${falls ? 'the pitch falls after it' : 'let the pitch fall after it'}`} onClick={() => move(si, pi, i)}>{k}</button>
                })}
              </span>
            )
          })}
        </p>
        {lines[si] && (
          <ul className="reading-names">
            {lines[si].words.map((w) => <li key={w.from}>{lines[si]!.line.tokens.slice(w.from, w.to + 1).map((t) => t.surface).join('')}<PatternName id={w.pattern} /></li>)}
          </ul>
        )}
        {doubts?.of === lines && doubts.found[si].length > 0 && (
          <ul className="reading-doubts" aria-label="Where the dictionary disagrees">
            {doubts.found[si].map((d) => (
              <li key={d.token}>
                <BookOpen size={17} aria-hidden />
                {d.kind === 'reading' ? <>
                  <span>The voice reads <b>{d.word}</b> as <b>{d.voice}</b>. {d.both ? <>That reading exists, but the dictionary takes <b>{d.book}</b> here.</> : <>The dictionary has <b>{d.book}</b>.</>}</span>
                  <Button onClick={() => onWrite(si, lines[si]!.text, d.token, d.book)}>Use {d.book}</Button>
                </> : <>
                  <span>The dictionary has another accent for <b>{d.word}</b>: <b>{d.marks}</b></span>
                  <Button onClick={() => onChange(accents.map((x, a) => (a === si ? x.map((y, b) => (b === d.phrase ? d.accent : y)) : x)))}>Use this accent</Button>
                </>}
              </li>
            ))}
          </ul>
        )}
        </div>
      ))}
    </div>
  )
}

export function SayPage() {
  const { voice, items, settings, set, go, fail, toast } = useApp()
  const [text, setText] = useLocal('yokuyo.say', '')
  const [heard, setHeard] = useState<{ text: string; style: number; sentences: VoiceSentence[] } | null>(null)
  const [accents, setAccents] = useState<number[][]>([])
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef({ heard, accents })
  latest.current = { heard, accents }
  const area = useRef<HTMLTextAreaElement>(null)
  const style = voiceStyle(settings.voiceStyle)
  const ready = !!voice?.ok && voice.installed
  const clean = text.trim()
  const own = (s: VoiceSentence[]) => s.map((x) => x.phrases.map((p) => p.accent))

  useEffect(() => {
    setProblem('')
    if (!ready || !clean) return setHeard(null)
    let live = true
    const t = setTimeout(() => {
      window.yokuyo.voice.read(clean, style).then((sentences) => {
        if (!live) return
        const { heard: before, accents: set } = latest.current
        setAccents(before ? keepAccents(before.sentences, set, sentences) : own(sentences))
        setHeard({ text: clean, style, sentences })
      }, (e) => { if (live) { setHeard(null); setProblem(message(e)) } })
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [clean, style, ready])

  const current = heard?.text === clean ? heard : null
  const changed = !!current && JSON.stringify(accents) !== JSON.stringify(own(current.sentences))
  const said = useMemo(() => items.filter((m) => m.source.type === 'voice' && !m.source.book).sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt)), [items])

  const practice = async () => {
    if (!clean || busy) return
    setBusy(true)
    try {
      const item = await window.yokuyo.voice.say(clean, style, changed ? accents : undefined)
      if (!useApp.getState().items.some((i) => i.id === item.id)) useApp.setState((s) => ({ items: [item, ...s.items] }))
      go({ name: 'studio', mediaId: item.id })
    } catch (e) { fail(e); setBusy(false) }
  }
  const remove = (m: MediaItem) => window.yokuyo.library.remove(m.id).then(() => toast('Removed the sentence'), fail)

  return (
    <main className="page say-page">
      <h1>Say anything</h1>
      <p className="page-lead">Type a sentence. A synthetic voice says it, and you practice the pitch it used.</p>
      {!ready ? <section className="say-setup"><VoiceSetup /></section> : (
        <form className="say-form" onSubmit={(e) => { e.preventDefault(); void practice() }}>
          <textarea ref={area} lang="ja" rows={3} maxLength={MAX_TEXT} autoFocus value={text} aria-label="Your sentence" placeholder="ここに日本語を書いてください。" spellCheck={false}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void practice() } }} />
          {!clean && <div className="row">{IDEAS.map((i) => <Button key={i} lang="ja" onClick={() => { setText(i); area.current?.focus() }}>{i}</Button>)}</div>}
          {problem && <p className="is-error" role="status">{problem}</p>}
          {current && (
            <div className="say-reading">
              <Reading sentences={current.sentences} accents={accents} onChange={setAccents} onWrite={(...where) => { const next = writeInKana(clean, current.sentences.map((s) => s.text), ...where); if (next) setText(next) }} />
              <p className="quiet">This is how the voice reads it. It can guess an accent wrong, above all in names. Click a kana to let the pitch fall after it, or click where it falls now to keep it up. If a word is misread, write it in kana.</p>
              {changed && <div className="row"><Button variant="plain" onClick={() => setAccents(own(current.sentences))}>Back to the voice’s own accents</Button></div>}
            </div>
          )}
          <div className="row say-go">
            <Select hideLabel label="Voice" value={String(style)} onChange={(v) => void set({ voiceStyle: +v })} options={VOICES.map((v) => ({ value: String(v.style), label: v.name }))} />
            <Button type="submit" variant="voice" disabled={!clean || busy || !!problem}><Mic size={17} aria-hidden />{busy ? 'Getting it ready' : 'Practice this'}</Button>
          </div>
        </form>
      )}
      {said.length > 0 && (
        <section aria-labelledby="said-title">
          <h2 id="said-title">Your sentences</h2>
          <ul className="said-list">
            {said.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => go({ name: 'studio', mediaId: m.id })}>
                  <strong lang="ja">{m.title}</strong>
                  <span className="quiet">{m.source.type === 'voice' && voiceName(m.source.style)}, {ago(m.lastOpenedAt ?? m.addedAt)}{m.takeCount > 0 && `, ${plural(m.takeCount, 'take')}`}</span>
                </button>
                {m.bestScore !== undefined && <span className="best" aria-label={`Best score ${Math.round(m.bestScore)}`}><b>{Math.round(m.bestScore)}</b></span>}
                <IconButton label="Remove" onClick={() => remove(m)}><Trash2 size={17} /></IconButton>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ready && <p className="credits quiet">Voice: VOICEVOX Nemo</p>}
    </main>
  )
}
