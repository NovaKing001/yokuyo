import { useEffect, useState } from 'react'
import type { JellyfinStatus } from '@shared/types'
import { Progress } from '@/components/ui'
import { useKnownWords } from '@/known/marks'
import { plural } from '@/lib/format'
import { SignIn } from '@/settings/Watching'
import { useApp } from '@/store/app'
import { AnkiRow } from './AnkiRow'
import { Row } from './Row'

function JellyfinRow() {
  const { settings, set, fail } = useApp()
  const [status, setStatus] = useState<JellyfinStatus | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    window.yokuyo.jellyfin.status().then(setStatus, fail)
    return window.yokuyo.jellyfin.onChange(setStatus)
  }, [fail])
  const on = () => void set({ jellyfin: true })
  return (
    <Row name="Jellyfin" about="Watch from your own server" done={settings.jellyfin && status?.signedIn ? status.server ?? 'Signed in' : undefined}
      action={open ? 'Close' : status?.signedIn ? 'Turn on' : 'Sign in'} busy={!status} onAction={() => (status?.signedIn ? on() : setOpen(!open))}>
      {open && !status?.signedIn && <SignIn done={(s) => { setStatus(s); setOpen(false); on() }} />}
    </Row>
  )
}

function DictionaryRow() {
  const { dictionaries, dictionaryAdding: adding, addDictionaries } = useApp()
  const own = dictionaries.filter((d) => !d.builtIn && !d.mine).length
  return (
    <Row name="Your dictionaries" about="Yomitan .zip files, or the file from Export Dictionary Collection in Yomitan. English meanings are already in Yokuyo" done={own ? plural(own, 'dictionary', 'dictionaries') : undefined}
      action={own ? 'Add more' : 'Add'} busy={!!adding} onAction={() => void addDictionaries()}>
      {adding && <div role="status"><p className="quiet">Adding {adding.now ?? adding.name}. You can go on in the meantime.</p><Progress value={adding.progress} label={`Adding ${adding.now ?? adding.name}`} /></div>}
    </Row>
  )
}

function AsbplayerRow() {
  const { settings, set, fail } = useApp()
  const status = useKnownWords((k) => k.status)
  const [busy, setBusy] = useState(false)
  useEffect(() => { window.yokuyo.known.status().then((next) => useKnownWords.setState({ status: next }), fail) }, [fail])
  const words = status?.asb?.words
  const bring = async () => {
    if (words) return set({ knownWords: true })
    setBusy(true)
    try {
      if (!(await window.yokuyo.known.importAsb())) return
      useKnownWords.setState({ status: await window.yokuyo.known.status() })
      await set({ knownWords: true })
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <Row name="Known words from asbplayer" about={words ? 'Colors the words you already marked there' : 'In asbplayer, open the settings, go to Annotation and press Export Words. Then choose that file here'} done={words && settings.knownWords ? plural(words, 'word') : undefined}
      action={busy ? 'Reading' : words ? 'Turn on' : 'Choose the file'} busy={busy || !status} onAction={() => void bring()} />
  )
}

export function Connect({ jellyfin }: { jellyfin: boolean }) {
  return <ul className="ob-rows">{jellyfin && <JellyfinRow />}<AnkiRow /><DictionaryRow /><AsbplayerRow /></ul>
}
