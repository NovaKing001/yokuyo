import { useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpToLine, Plus, Trash2 } from 'lucide-react'
import type { Dictionary } from '@shared/types'
import { Button, Dialog, IconButton, Progress, Switch } from '@/components/ui'
import { fileSize, plural } from '@/lib/format'
import { useApp } from '@/store/app'

function contents(d: Dictionary): string {
  if (d.builtIn) return 'Meanings in English. Comes with Yokuyo.'
  if (d.mine) return `${plural(d.entries, 'definition')} you wrote. To change one, look the word up.`
  return [d.entries ? plural(d.entries, 'entry', 'entries') : '', d.pitches ? plural(d.pitches, 'pitch accent') : '', d.frequencies ? plural(d.frequencies, 'word frequency', 'word frequencies') : '', fileSize(d.bytes)].filter(Boolean).join(', ')
}

/** With more dictionaries than this, moving one up step by step takes too long. */
const MANY = 6

export function DictionarySettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { dictionaries: all, dictionaryAdding: adding, addDictionaries, fail, toast } = useApp()
  const [removing, setRemoving] = useState<Dictionary | null>(null)
  const change = (p: Promise<Dictionary[]>) => p.then((dictionaries) => useApp.setState({ dictionaries }), fail)
  const api = window.yokuyo.dictionaries
  const remove = (d: Dictionary) => {
    setRemoving(null)
    void change(api.remove(d.id)).then(() => toast(`Removed “${d.title}”`))
  }
  return (
    <Section id="dictionaries" title="Dictionaries">
      <p>Add dictionaries of your own, such as Japanese ones that explain words in Japanese. Their definitions appear when you look up a word, in this order. Frequency dictionaries say how common a word is, for the fields of your Anki cards. Yokuyo reads dictionaries made for Yomitan or Yomichan, as .zip files.</p>
      <p>To bring all your dictionaries from Yomitan at once, open its settings, choose <strong>Export Dictionary Collection</strong> under Backup, and add that file here.</p>
      <ul className="dictionaries">
        {all.map((d, i) => (
          <li key={d.id}>
            <Switch label={d.title} hint={contents(d)} checked={d.enabled} onChange={(on) => change(api.enable(d.id, on))} />
            <div className="dictionary-actions">
              {all.length > MANY && <IconButton label={`Move “${d.title}” to the top`} disabled={i === 0} onClick={() => change(api.move(d.id, -i))}><ArrowUpToLine size={18} /></IconButton>}
              <IconButton label={`Move “${d.title}” up`} disabled={i === 0} onClick={() => change(api.move(d.id, -1))}><ArrowUp size={18} /></IconButton>
              <IconButton label={`Move “${d.title}” down`} disabled={i === all.length - 1} onClick={() => change(api.move(d.id, 1))}><ArrowDown size={18} /></IconButton>
              {d.builtIn ? <span className="icon-gap" /> : <IconButton label={`Remove “${d.title}”`} onClick={() => setRemoving(d)}><Trash2 size={17} /></IconButton>}
            </div>
            {(d.author || d.about || d.attribution) && (
              <details><summary>About this dictionary</summary><div className="dictionary-about" lang="ja">{[d.author, d.revision && `Edition: ${d.revision}`, d.about, d.attribution].filter(Boolean).map((t, k) => <p key={k}>{t}</p>)}</div></details>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="tool" role="status">
          <div><strong>Adding {adding.now ?? adding.name}</strong><span className="quiet">{adding.now ? 'A whole collection can take several minutes. You can go on using Yokuyo. If you cancel, none of it is added.' : 'A big dictionary can take a minute. You can go on using Yokuyo.'}</span></div>
          <Button variant="plain" onClick={() => api.cancelAdd().catch(fail)}>Cancel</Button>
          <Progress value={adding.progress} label={`Adding ${adding.now ?? adding.name}`} />
        </div>
      ) : <Button variant={all.length > 1 ? 'soft' : 'solid'} onClick={() => addDictionaries()}><Plus size={17} aria-hidden />Add a dictionary</Button>}
      {removing && (
        <Dialog title="Remove this dictionary?" className="dialog-small" onClose={() => setRemoving(null)} footer={
          <><Button onClick={() => setRemoving(null)}>Keep it</Button><Button variant="solid" onClick={() => remove(removing)}>Remove</Button></>
        }><p>{removing.mine ? <>All {plural(removing.entries, 'definition')} you wrote are deleted. This can’t be undone.</> : <>“{removing.title}” is deleted from Yokuyo. The file you added it from stays where it is, and so do the words you saved.</>}</p></Dialog>
      )}
    </Section>
  )
}
