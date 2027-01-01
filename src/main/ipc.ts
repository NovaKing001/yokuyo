import type { YokuyoApi } from '@shared/types'

/** Everything the page can call. Events and the two synchronous members live in the preload. */
type Remote<T> = Omit<T, 'onChange' | 'onProgress' | 'onWeb'>
export type MainApi = {
  [K in Exclude<keyof YokuyoApi, 'platform' | 'pathForFile' | 'openExternal' | 'about'>]: Remote<YokuyoApi[K]>
} & { app: Pick<YokuyoApi, 'openExternal' | 'about'> }

/** One channel for calls: ('library.get', [id]) → Reply. Electron would wrap thrown errors in its own words. */
export const CALL = 'yokuyo:call'
export type Reply = { ok: true; value: unknown } | { ok: false; error: string }

export interface Events {
  'library:change': Parameters<Parameters<YokuyoApi['library']['onChange']>[0]>[0]
  'jobs:change': Parameters<Parameters<YokuyoApi['jobs']['onChange']>[0]>[0]
  'takes:change': undefined
  'books:change': Parameters<Parameters<YokuyoApi['books']['onChange']>[0]>[0]
  'speakers:change': Parameters<Parameters<YokuyoApi['speakers']['onChange']>[0]>[0]
  'dictionaries:change': Parameters<Parameters<YokuyoApi['dictionaries']['onChange']>[0]>[0]
  'dictionaries:progress': Parameters<Parameters<YokuyoApi['dictionaries']['onProgress']>[0]>[0]
  'asbplayer:change': Parameters<Parameters<YokuyoApi['asbplayer']['onChange']>[0]>[0]
  'jellyfin:change': Parameters<Parameters<YokuyoApi['jellyfin']['onChange']>[0]>[0]
  'jimaku:change': Parameters<Parameters<YokuyoApi['jimaku']['onChange']>[0]>[0]
  'anki:change': Parameters<Parameters<YokuyoApi['anki']['onChange']>[0]>[0]
  'known:change': Parameters<Parameters<YokuyoApi['known']['onChange']>[0]>[0]
  'pictures:change': Parameters<Parameters<YokuyoApi['pictures']['onChange']>[0]>[0]
  'pictures:web': Parameters<Parameters<YokuyoApi['pictures']['onWeb']>[0]>[0]
  'whisper:progress': Parameters<Parameters<YokuyoApi['whisper']['onProgress']>[0]>[0]
  'voice:progress': Parameters<Parameters<YokuyoApi['voice']['onProgress']>[0]>[0]
  'updates:change': Parameters<Parameters<YokuyoApi['updates']['onChange']>[0]>[0]
  'tools:progress': Parameters<Parameters<YokuyoApi['tools']['onProgress']>[0]>[0]
}
