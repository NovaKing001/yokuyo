import { useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { JellyfinStatus, PopupTrigger, Settings } from '@shared/types'
import { Button, Select, Slider, Switch } from '@/components/ui'
import { message } from '@/lib/format'
import { useShortcutName } from '@/lib/shortcuts'
import { useTyped } from './Books'
import { FuriganaOwn, WatchFurigana } from './Furigana'
import { PopupLook } from './PopupLook'
import { useApp } from '@/store/app'
import { PLAY, SIGNS, playWay, wayOf, type PlayWay } from '@/watch/play'
import { SpokenColor } from './SpokenColor'
import { WatchStop } from './WatchStop'

type SectionType = ComponentType<{ id: string; title: string; children: ReactNode }>

export function WatchSettings({ Section }: { Section: SectionType }) {
  const { settings: s, set } = useApp()
  return (
    <Section id="watching" title="Watching">
      <Switch label="Watch mode" hint="Adds a Watch button to your videos: a big picture, with subtitles you can look words up in. Practice stays as it is." checked={s.watchMode} onChange={(v) => set({ watchMode: v })} />
      {s.watchMode && (
        <>
          <Select label="How to play" value={wayOf(s)} onChange={(v) => set(playWay(v as PlayWay))} options={PLAY.map(({ value, label }) => ({ value, label }))} />
          <Slider label="Size of the subtitles" min={0.6} max={2} step={0.1} value={s.watchSize} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ watchSize: v })} />
          <WatchFurigana />
          {s.watchFurigana && <FuriganaOwn />}
          <Switch label="Light up words as they’re spoken" hint="Each word fills with color while it is said, as in Practice" checked={s.watchSpoken} onChange={(v) => set({ watchSpoken: v })} />
          {s.watchSpoken && <SpokenColor />}
          {s.watchSpoken && s.jellyfin && <Switch label="Listen to Jellyfin videos for it" hint="Yokuyo reads the video from your server a second time to hear when each word is said. Off, it guesses, and words can light up noticeably early or late." checked={s.watchSpokenJellyfin} onChange={(v) => set({ watchSpokenJellyfin: v })} />}
          <Switch label="Blur the translation" hint="It gets clear when you point at it" checked={s.watchBlur} onChange={(v) => set({ watchBlur: v })} />
          <Switch label="Pause while I point at the subtitles" hint="The video plays on when the pointer leaves them" checked={s.watchHoverPause} onChange={(v) => set({ watchHoverPause: v })} />
          <WatchStop />
          <Select label="Signs and songs in the video" value={s.watchSigns} onChange={(v) => set({ watchSigns: v as Settings['watchSigns'] })} options={SIGNS} />
          <p className="quiet">For .ass subtitles, which can place translated signs and song texts in the picture, with their own fonts and colors. What people say stays in Yokuyo’s look, so you can point at the words.</p>
        </>
      )}
    </Section>
  )
}

export function PopupSettings({ Section }: { Section: SectionType }) {
  const { settings: s, set } = useApp()
  const held = useShortcutName('pointWord')
  return (
    <Section id="popup" title="Pop-up dictionary">
      <Switch label="Look words up where they stand" hint="Meaning and pitch in a small window beside the word, from the same dictionaries as everywhere. Also for words inside a definition." checked={s.popupDictionary} onChange={(v) => set({ popupDictionary: v })} />
      {s.popupDictionary && (
        <>
          <Select label="Opens when I" value={s.popupTrigger} onChange={(v) => set({ popupTrigger: v as PopupTrigger })}
            options={[{ value: 'hover', label: 'Point at a word' }, { value: 'shift', label: held ? `Hold ${held} and point at a word` : 'Hold a key and point at a word' }, { value: 'click', label: 'Click a word' }]} />
          <p className="quiet">{s.popupTrigger === 'hover' ? `Works over the subtitles in Watch and over definitions.${held ? ` In Practice, hold ${held}.` : ''}` : held ? `${held} also works over the lines in Practice.` : 'Choose the key under Shortcuts.'}{s.popupAutoClose ? '' : ' A click keeps the window open.'}</p>
          <Switch label="Pause the video meanwhile" checked={s.popupPause} onChange={(v) => set({ popupPause: v })} />
          <Switch label="Close it by itself when I leave it" hint="Also after a click. Going back to it, or to its word, keeps it open." checked={s.popupAutoClose} onChange={(v) => set({ popupAutoClose: v })} />
          {s.popupAutoClose && <Slider label="Closes after" min={0.5} max={10} step={0.5} value={s.popupCloseSec} format={(v) => (v === 1 ? '1 second' : `${v} seconds`)} onChange={(v) => set({ popupCloseSec: v })} />}
          <Switch label="Real recordings of words" hint="Hear it, and the word’s sound on Anki cards, use a person from JapanesePod101 or Wiktionary when they have the word. Yokuyo asks these sites for it. The synthetic voice says the rest." checked={s.wordRecordings} onChange={(v) => set({ wordRecordings: v })} />
          <Switch label="Pictures for words" hint="Paste, drop or search for a picture in the pop-up. The word keeps it." checked={s.wordPictures} onChange={(v) => set({ wordPictures: v })} />
          {s.wordPictures && <Switch label="Find a picture by itself" hint="From いらすとや, for words that have none in your dictionaries and none from you. Yokuyo asks the site for each of them, and only takes a drawing with the word in its title." checked={s.pictureAuto} onChange={(v) => set({ pictureAuto: v })} />}
          {s.wordPictures && <Select label="Size of the picture" value={s.pictureSize} onChange={(v) => set({ pictureSize: v as Settings['pictureSize'] })} options={[{ value: 'small', label: 'Small, beside the definition' }, { value: 'wide', label: 'Wide, above the definition' }]} />}
          {s.wordPictures && <PictureSuffix />}
          {s.wordPictures && s.anki.enabled && <Switch label="Put the picture on Anki cards" hint="In the field you chose for it, or below the meaning" checked={s.pictureOnCards} onChange={(v) => set({ pictureOnCards: v })} />}
          <PopupLook />
        </>
      )}
    </Section>
  )
}

function SignIn({ done }: { done: (s: JellyfinStatus) => void }) {
  const [url, setUrl] = useState('')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const api = window.yokuyo.jellyfin
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; void api.quickStop() } }, [api])
  const run = async (f: () => Promise<JellyfinStatus | null>) => {
    setBusy(true)
    setError(null)
    try {
      const s = await f()
      if (s && alive.current) done(s)
    } catch (e) { if (alive.current) setError(message(e)) } finally { if (alive.current) { setBusy(false); setCode(null); setPassword('') } }
  }
  const quick = () => run(async () => { const { code: c } = await api.quickStart(url); setCode(c); return api.quickWait() })
  if (code) {
    return (
      <div className="jf-code" role="status">
        <p>Open Jellyfin where you are signed in already, choose <strong>Quick Connect</strong> in the menu of your user, and type this code:</p>
        <output>{code}</output>
        <Button variant="plain" onClick={() => void api.quickStop()}>Cancel</Button>
      </div>
    )
  }
  return (
    <form className="jf-form" onSubmit={(e) => { e.preventDefault(); void run(() => api.signIn({ url, user, password })) }}>
      <label className="field"><span className="field-label">Address of your server</span><input type="text" value={url} placeholder="http://192.168.1.20:8096" spellCheck={false} autoComplete="off" onChange={(e) => setUrl(e.target.value)} /></label>
      <div className="jf-who">
        <label className="field"><span className="field-label">User name</span><input type="text" value={user} spellCheck={false} autoComplete="off" onChange={(e) => setUser(e.target.value)} /></label>
        <label className="field"><span className="field-label">Password</span><input type="password" value={password} autoComplete="off" onChange={(e) => setPassword(e.target.value)} /></label>
      </div>
      {/^http:\/\//i.test(url.trim()) && !/^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[\w-]+(:|\/|$)|[\w.-]+\.(local|lan|home|internal)(:|\/|$))/i.test(url.trim()) && <p className="word-unsure">This address isn’t encrypted. Over the internet, others could read your password. Use https:// if your server has it.</p>}
      {error && <p role="alert" className="is-error">{error}</p>}
      <div className="row">
        <Button type="submit" variant="solid" disabled={busy || !url.trim() || !user.trim()}>{busy ? 'Connecting' : 'Sign in'}</Button>
        <Button disabled={busy || !url.trim()} onClick={quick}>Use Quick Connect</Button>
      </div>
    </form>
  )
}

export function JellyfinSettings({ Section }: { Section: SectionType }) {
  const { settings: s, set, fail, go } = useApp()
  const [status, setStatus] = useState<JellyfinStatus | null>(null)
  useEffect(() => {
    window.yokuyo.jellyfin.status().then(setStatus, fail)
    return window.yokuyo.jellyfin.onChange(setStatus)
  }, [fail])
  return (
    <Section id="jellyfin" title="Jellyfin">
      <Switch label="Watch from my Jellyfin server" hint="Browse your own server in Yokuyo and play from it, with its subtitles. Nothing is downloaded until you practice a video." checked={s.jellyfin} onChange={(v) => set({ jellyfin: v })} />
      {s.jellyfin && status && (status.signedIn ? (
        <>
          <div className="tool">
            <div><strong>{status.server}</strong><span className="quiet">Signed in as {status.user}, {status.url}</span></div>
            <Button onClick={() => go({ name: 'jellyfin' })}>Browse</Button>
            <Button variant="plain" onClick={() => window.yokuyo.jellyfin.signOut().then(setStatus, fail)}>Sign out</Button>
          </div>
          <p className="quiet">{status.locked ? 'Your password isn’t kept. The sign-in is encrypted with the password store of your desktop.' : 'Your password isn’t kept. The sign-in is in a file that only your user account can read, but it isn’t encrypted, because no password store such as GNOME Keyring or KWallet is running. With one, sign out and in again.'}</p>
        </>
      ) : <SignIn done={setStatus} />)}
    </Section>
  )
}

function PictureSuffix() {
  const { settings: s, set } = useApp()
  const [text, setText, keep] = useTyped(s.pictureSuffix, (pictureSuffix) => void set({ pictureSuffix }))
  return (
    <label className="field"><span className="field-label">Add to picture searches</span>
      <input type="text" lang="ja" maxLength={60} value={text} placeholder="Nothing" spellCheck={false} autoComplete="off" onChange={(e) => setText(e.target.value)} onBlur={keep} />
      <span className="quiet">Comes after the word on Google and Bing. With イラスト, 傘 is searched as 傘 イラスト.</span></label>
  )
}
