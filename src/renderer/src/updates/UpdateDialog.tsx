import { useEffect, useRef } from 'react'
import { Button, Dialog, Progress } from '@/components/ui'
import { One } from '@/help/HelpPage'
import { parse, textOf } from '@/help/markdown'
import { useApp } from '@/store/app'
import { openReleases } from './github'
import { cancelDownload, download, restart, skipVersion, useUpdates } from './store'

const close = () => useUpdates.setState({ open: false })
const day = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
/** The notes as they are on GitHub, but for how to start the file there: here a button does that. */
const textFor = (notes: string) => parse(notes).filter((b) => !(b.kind === 'text' && textOf(b).startsWith('To run it')))

/** What is new, in every version since the one that is running, and the way to get it. */
export function UpdateDialog() {
  const s = useUpdates((u) => u.status)
  const route = useApp((a) => a.route)
  const first = useRef(route)
  useEffect(() => { if (route !== first.current) close() }, [route]) // a link in the text went to a page
  const newest = s?.news[0]
  useEffect(() => { if (!newest) close() }, [newest])
  if (!s || !newest) return null
  const mb = s.size ? ` (${Math.round(s.size / 1e6)} MB)` : ''
  const footer = s.stage === 'ready' ? (
    <><Button onClick={close}>Later</Button><Button variant="solid" onClick={restart}>Restart now</Button></>
  ) : s.stage === 'downloading' ? (
    <><Button onClick={cancelDownload}>Stop</Button><Button variant="solid" onClick={close}>Go on using Yokuyo</Button></>
  ) : (
    <>
      <Button variant="plain" className="update-skip" onClick={() => { void skipVersion(newest.version); close() }}>Skip this version</Button>
      <Button onClick={close}>Later</Button>
      {s.canInstall ? <Button variant="solid" onClick={download}>Update{mb}</Button> : <Button variant="solid" onClick={openReleases}>Get it on GitHub</Button>}
    </>
  )
  return (
    <Dialog title={`Yokuyo ${newest.version} is here`} onClose={close} className="update-dialog" footer={footer}>
      {s.stage === 'downloading' && <div className="update-state" role="status"><p>Downloading{s.progress ? `, ${Math.round(s.progress * 100)}%` : ''}</p><Progress value={s.progress} label="Download of the new version" /></div>}
      {s.stage === 'ready' && <div className="update-state" role="status"><p><strong>It’s ready.</strong> {s.savedAs ? <>The new version is beside the old one, at <code>{s.savedAs}</code>. Start that file from now on.</> : s.installer ? 'Yokuyo closes, puts the new version in and opens again. That takes about a minute.' : 'Restart now, or go on and get it the next time you start Yokuyo.'}</p></div>}
      {!s.stage && <p className="quiet">You have {s.current}. Your library, recordings and settings stay as they are.</p>}
      {s.news.map((r) => (
        <section key={r.version} className="help-text update-notes">
          {s.news.length > 1 && <h2>{r.version}{r.at > 0 && <small>{day(r.at)}</small>}</h2>}
          {textFor(r.notes).map((b, i) => <One key={i} block={b} page="README" open={(page, at) => useApp.getState().go({ name: 'help', page, at })} />)}
        </section>
      ))}
    </Dialog>
  )
}
