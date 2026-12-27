import { Ear } from 'lucide-react'
import { OTHER_WORDS, type Heard } from '@/lib/heard'

export function HeardNote({ heard }: { heard: Heard | undefined }) {
  if (!heard || heard.state === 'failed') return null
  if (heard.state === 'listening') return <p className="heard is-waiting" role="status"><Ear size={16} aria-hidden />Checking the words</p>
  const { text, parts, same } = heard
  return (
    <div className="heard" role="status">
      <Ear size={16} aria-hidden />
      <div>
        {text ? <p>Heard: <span lang="ja">{parts.map((p, i) => (p.ok ? <span key={i}>{p.text}</span> : <mark key={i}>{p.text}</mark>))}</span></p> : <p>Whisper heard no words.</p>}
        {same < OTHER_WORDS && <small>{text ? 'This sounds like other words than the line, so the score may not mean much.' : 'The score may not mean much.'}</small>}
      </div>
    </div>
  )
}
