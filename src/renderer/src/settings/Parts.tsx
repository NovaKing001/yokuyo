import type { ComponentType, ReactNode } from 'react'
import { PART_IDS, PARTS, partOn, switchPart } from '@shared/parts'
import { Switch } from '@/components/ui'
import { useApp } from '@/store/app'

export function PartsSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings, set } = useApp()
  return (
    <Section id="parts" title="Parts of Yokuyo">
      <p>Switch off what you don’t use. It leaves the menu, and nothing of it is loaded. Nothing you saved is deleted: switch it on again and everything is back.</p>
      {PART_IDS.map((id) => <Switch key={id} label={PARTS[id].name} hint={PARTS[id].about} checked={partOn(settings, id)} onChange={(on) => set(switchPart(useApp.getState().settings, id, on))} />)}
    </Section>
  )
}
