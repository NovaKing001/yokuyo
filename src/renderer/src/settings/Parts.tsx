import type { ComponentType, ReactNode } from 'react'
import { PART_IDS, PARTS, partOn, switchPart } from '@shared/parts'
import { Button, Switch } from '@/components/ui'
import { useApp } from '@/store/app'

export function PartsSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings, set } = useApp()
  return (
    <Section id="parts" title="Parts of Yokuyo">
      <p>Turn off what you don’t use. It leaves the menu, and nothing of it is loaded. Nothing you saved is deleted: turn it on again and everything is back.</p>
      <Button onClick={() => useApp.setState({ onboarding: true, settingsOver: null })}>Open the welcome page</Button>
      {PART_IDS.map((id) => <Switch key={id} label={PARTS[id].name} hint={PARTS[id].about} checked={partOn(settings, id)} onChange={(on) => set(switchPart(useApp.getState().settings, id, on))} />)}
    </Section>
  )
}
