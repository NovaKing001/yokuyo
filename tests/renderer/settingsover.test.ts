import { beforeEach, expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { useApp } from '../../src/renderer/src/store/app'

const app = useApp.getState
beforeEach(() => useApp.setState({ route: { name: 'watch', mediaId: 'a' }, settingsOver: null, settings: { ...DEFAULT_SETTINGS, watchMode: true } }))

test('settings open on top of a video, which stays', () => {
  app().go({ name: 'settings', section: 'look' })
  expect(app().route).toEqual({ name: 'watch', mediaId: 'a' })
  expect(app().settingsOver).toEqual({ section: 'look' })
  app().closeSettings()
  expect(app()).toMatchObject({ route: { name: 'watch' }, settingsOver: null })
})
test('from any other page they are a page', () => {
  app().go({ name: 'library' })
  app().go({ name: 'settings' })
  expect(app()).toMatchObject({ route: { name: 'settings' }, settingsOver: null })
})
test('going elsewhere closes them', () => {
  app().go({ name: 'settings' })
  app().go({ name: 'jellyfin' })
  expect(app().settingsOver).toBeNull()
})
test('a page that was switched off is left once they are closed', () => {
  app().go({ name: 'settings' })
  useApp.setState({ settings: { ...app().settings, watchMode: false } })
  app().closeSettings()
  expect(app().route.name).toBe('library')
})
