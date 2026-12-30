import { PARTS, switchPart, type PartId } from '@shared/parts'
import { Button } from '@/components/ui'
import { useApp } from '@/store/app'

/** In place of the settings of a part that is off. The one switch for it is under “Parts of Yokuyo”; from here it can be brought back. */
export function PartOff({ id }: { id: PartId }) {
  const set = useApp((s) => s.set)
  const { name, about } = PARTS[id]
  return (
    <div className="tool">
      <div><strong>{name} is off</strong><span className="quiet">{about}</span></div>
      <Button onClick={() => set(switchPart(useApp.getState().settings, id, true))}>Turn it on</Button>
    </div>
  )
}
