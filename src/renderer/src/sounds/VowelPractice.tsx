import { useEffect, useRef, useState } from 'react'
import { Check, Mic, Square } from 'lucide-react'
import { VOWEL_IDS, ZONES, judgeVowel, liveSpot, type Fault, type Spot, type VowelId, type VowelVerdict } from '@engine/core/vowel'
import { Button } from '@/components/ui'
import { hush } from '@/lessons/sound'
import { MIC_HELP, micProblem } from '@/lib/mic'
import { useMic } from './useMic'

export const KANA_OF: Record<VowelId, string> = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' }
const FIX: Record<Fault, string> = {
  open: 'Close the mouth a little: the tongue is too low.', shut: 'Open the mouth a little more.',
  front: 'Draw the tongue back a little.', back: 'Bring the tongue forward a little, and relax the lips.',
}
const W = 460, H = 330, PAD = 30
const F2 = [Math.log(2950), Math.log(700)], F1 = [Math.log(235), Math.log(1050)]
const px = (p: Spot): [number, number] => [PAD + ((p[1] - F2[0]) / (F2[1] - F2[0])) * (W - 2 * PAD), PAD + ((p[0] - F1[0]) / (F1[1] - F1[0])) * (H - 2 * PAD)]
const kx = (W - 2 * PAD) / (F2[1] - F2[0]), ky = (H - 2 * PAD) / (F1[1] - F1[0])
/** Outline of the place where most native speakers say a vowel. */
function zonePath(v: VowelId, size: number): string {
  const { mid, cov: [a, b, c] } = ZONES[v], l1 = Math.sqrt(a), l2 = b / l1, l3 = Math.sqrt(c - l2 * l2), [cx, cy] = px(mid)
  return `M${Array.from({ length: 48 }, (_, i) => { const w = (i / 48) * 2 * Math.PI, y = l1 * Math.cos(w), x = l2 * Math.cos(w) + l3 * Math.sin(w); return `${(cx + size * x * kx).toFixed(1)} ${(cy + size * y * ky).toFixed(1)}` }).join('L')}Z`
}

export function VowelChart({ want, trail = [], onPick }: { want?: VowelId; trail?: Spot[]; onPick?: (v: VowelId) => void }) {
  const inside = (p: Spot): [number, number] => { const [x, y] = px(p); return [Math.min(W - 8, Math.max(8, x)), Math.min(H - 8, Math.max(8, y))] }
  const dots = trail.map(inside), last = dots[dots.length - 1]
  return (
    <svg className="vowel-chart" viewBox={`0 0 ${W} ${H}`} role={onPick ? 'group' : 'img'} aria-label="Vowel chart: left is the front of the mouth, top is a nearly shut mouth">
      <text x={PAD - 14} y={16}>tongue forward</text><text x={W - PAD + 14} y={16} textAnchor="end">tongue back</text>
      <text x={PAD - 14} y={H - 8}>mouth open</text>
      {VOWEL_IDS.map((v) => <path key={v} className={`vowel-zone ${v === want ? 'is-want' : ''}`} d={zonePath(v, 1.7)} />)}
      {dots.length > 1 && <polyline className="vowel-trail" points={dots.map((d) => d.join(',')).join(' ')} />}
      {VOWEL_IDS.map((v) => {
        const [x, y] = px(ZONES[v].mid)
        const text = <text className={`vowel-kana ${v === want ? 'is-want' : ''}`} x={x} y={y + 9} textAnchor="middle" lang="ja">{KANA_OF[v]}</text>
        return onPick ? <g key={v} role="button" tabIndex={0} className="vowel-pick" aria-label={KANA_OF[v]} onClick={() => onPick(v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(v) } }}><circle cx={x} cy={y} r={27} />{text}</g> : <g key={v}>{text}</g>
      })}
      {last && <circle className="vowel-dot" cx={last[0]} cy={last[1]} r={9} />}
    </svg>
  )
}

const middle = (p: Spot[]): Spot => [0, 1].map((k) => p.map((q) => q[k]).sort((a, b) => a - b)[p.length >> 1]) as Spot
/** Seconds the vowel has to stay in its place. */
const HOLD = 0.6
const STEP = 0.04

/** Hold a vowel and watch where it is. The dot follows the voice while the microphone is on. */
export function VowelPractice({ want, onAnswer }: { want: VowelId; onAnswer: (right: boolean) => void }) {
  const { open, close, noise } = useMic()
  const [on, setOn] = useState(false)
  const [trail, setTrail] = useState<Spot[]>([])
  const [held, setHeld] = useState(0)
  const [said, setSaid] = useState<VowelVerdict | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const off = useRef<(() => void) | null>(null)
  const answer = useRef(onAnswer)
  answer.current = onAnswer
  const stop = () => { off.current?.(); off.current = null; close(); setOn(false); setTrail([]); setHeld(0) }
  useEffect(() => () => off.current?.(), [])

  const start = async () => {
    hush()
    setNote(null); setSaid(null); setOn(true)
    try {
      const mic = await open()
      if (!mic) return
      let n = 0, quiet = 0, best = 0, inside = 0, done = false
      let spots: Spot[] = []
      off.current = mic.onFrame((f) => {
        const voiced = f.hz > 0 && f.confidence > 0.5 && f.rmsDb > Math.max(noise.current + 8, -56)
        quiet = voiced ? 0 : quiet + 1
        if (quiet > 12 && spots.length) {
          // The end of a try. Very short ones were not meant as one.
          if (spots.length * STEP > 0.3 && !done) answer.current(false)
          spots = []; inside = best = 0; done = false
          setTrail([]); setHeld(0)
        }
        if (!voiced || n++ % 4) return
        const p = mic.latest && liveSpot(mic.latest().slice(-1600), f.hz)
        if (!p) return
        spots.push(p)
        const now = middle(spots.slice(-5)), v = judgeVowel(now, want)
        inside = v.fits ? inside + STEP : 0
        best = Math.max(best, inside)
        if (best >= HOLD && !done) { done = true; answer.current(true) }
        setTrail((t) => [...(spots.length === 1 ? [] : t.slice(-14)), now])
        setHeld(Math.min(1, best / HOLD))
        if (spots.length > 5) setSaid(v)
      })
    } catch (e) { setNote(MIC_HELP[micProblem(e)]); setOn(false) }
  }
  const toggle = useRef(() => {})
  toggle.current = () => { if (on) stop(); else void start() }
  useEffect(() => {
    const press = () => toggle.current()
    addEventListener('yokuyo:say', press)
    return () => removeEventListener('yokuyo:say', press)
  }, [])
  return (
    <div className="vowel-practice">
      <VowelChart want={want} trail={trail} />
      <div className="vowel-side">
        <Button variant="voice" className="main-btn" shortcut="main" onClick={() => toggle.current()}>{on ? <Square size={17} fill="currentColor" aria-hidden /> : <Mic size={19} aria-hidden />}{on ? 'Stop' : `Hold ${KANA_OF[want]}`}</Button>
        <div className="hold-bar" role="progressbar" aria-label="Held in place" aria-valuenow={Math.round(held * 100)}><span style={{ width: `${held * 100}%` }} /></div>
        <p className="sound-verdict" role="status">
          {note ?? (!said ? (on ? `Say a long ${KANA_OF[want]} at your normal pitch. The dot shows where it is.` : 'The dot follows your voice. Keep it in the bright area until the bar is full.')
            : said.fits ? <><Check size={20} aria-hidden /><span>{held >= 1 ? `That is ${KANA_OF[want]}.` : 'Yes, stay there.'}</span></>
              : <span>{said.nearest !== want && `Closer to ${KANA_OF[said.nearest]}. `}{said.faults.map((x) => FIX[x]).join(' ')}</span>)}
        </p>
        <small className="quiet">The chart allows for the height of your voice, so a deep voice aims for the same place.</small>
      </div>
    </div>
  )
}
