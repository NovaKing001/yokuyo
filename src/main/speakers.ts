import { randomUUID } from 'node:crypto'
import type { Speaker, SpeakerPatch, VoiceProfile } from '@shared/types'
import { UserError } from './errors'
import { readJson, writeJson } from './store'

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const above = (v: unknown): v is number => Number.isFinite(v) && (v as number) > 0
const ids = (v: unknown): string[] => [...new Set(Array.isArray(v) ? v.filter(isText) : [])]
const named = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '')

/** Only voices that make sense, and only those of the given media. */
function voicesOf(v: unknown, mediaIds: string[]): Record<string, VoiceProfile> {
  const out: Record<string, VoiceProfile> = {}
  for (const id of mediaIds) {
    const p = (v as Record<string, VoiceProfile> | null | undefined)?.[id]
    if (p && above(p.hz) && above(p.range) && above(p.voiced)) out[id] = { hz: p.hz, range: p.range, voiced: p.voiced, ...(above(p.pace) ? { pace: p.pace } : {}) }
  }
  return out
}

/** The voices the learner follows. Media that leave the library stay on the list: what was learned from them still counts. */
export class Speakers {
  private all: Speaker[] = []
  constructor(private readonly file: string, private readonly changed: (all: Speaker[]) => void) {}

  async load(): Promise<void> {
    const saved = await readJson<{ speakers?: Partial<Speaker>[] }>(this.file)
    const taken = new Set<string>()
    this.all = (Array.isArray(saved?.speakers) ? saved.speakers : []).flatMap((s) => {
      if (!isText(s?.id) || !named(s.name)) return []
      const mediaIds = ids(s.mediaIds).filter((id) => !taken.has(id))
      mediaIds.forEach((id) => taken.add(id))
      return [{ id: s.id, name: named(s.name), mediaIds, emulate: s.emulate !== false, voices: voicesOf(s.voices, mediaIds), createdAt: above(s.createdAt) ? s.createdAt : Date.now() }]
    })
  }
  list = (): Speaker[] => this.all

  private async put(next: Speaker): Promise<Speaker> {
    const rest = this.all.map((s) => {
      if (s.id === next.id || !s.mediaIds.some((id) => next.mediaIds.includes(id))) return s
      const mediaIds = s.mediaIds.filter((id) => !next.mediaIds.includes(id))
      return { ...s, mediaIds, voices: voicesOf(s.voices, mediaIds) }
    })
    this.all = rest.some((s) => s.id === next.id) ? rest.map((s) => (s.id === next.id ? next : s)) : [...rest, next]
    await this.save()
    return next
  }
  private async save(): Promise<void> {
    this.changed(this.all)
    await writeJson(this.file, { version: 1, speakers: this.all })
  }

  async add(name: string, mediaIds: string[]): Promise<Speaker> {
    if (!named(name)) throw new UserError('Give the speaker a name first.')
    return this.put({ id: randomUUID(), name: named(name), mediaIds: ids(mediaIds), emulate: true, voices: {}, createdAt: Date.now() })
  }

  async update(id: string, patch: SpeakerPatch): Promise<Speaker> {
    const old = this.all.find((s) => s.id === id)
    if (!old) throw new UserError('You no longer follow this speaker.')
    const mediaIds = patch.mediaIds ? ids(patch.mediaIds) : old.mediaIds
    return this.put({
      ...old, mediaIds,
      name: patch.name === undefined ? old.name : named(patch.name) || old.name,
      emulate: typeof patch.emulate === 'boolean' ? patch.emulate : old.emulate,
      voices: voicesOf({ ...old.voices, ...patch.voices }, mediaIds),
    })
  }

  async remove(id: string): Promise<void> {
    this.all = this.all.filter((s) => s.id !== id)
    await this.save()
  }
}
