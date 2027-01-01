import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { YokuyoApi } from '@shared/types'
import { CALL, type Events, type MainApi, type Reply } from '../main/ipc'

async function call(path: string, args: unknown[]): Promise<unknown> {
  const reply = (await ipcRenderer.invoke(CALL, path, args)) as Reply
  if (reply.ok) return reply.value
  throw new Error(reply.error)
}

/** Typed stubs: remote('library', ['list', 'get']) calls 'library.list' and so on in the main process. */
function remote<G extends keyof MainApi, M extends keyof MainApi[G] & string>(group: G, names: M[]): Pick<MainApi[G], M> {
  return Object.fromEntries(names.map((n) => [n, (...args: unknown[]) => call(`${group}.${n}`, args)])) as unknown as Pick<MainApi[G], M>
}

function on<E extends keyof Events>(event: E) {
  return (cb: (payload: Events[E]) => void): (() => void) => {
    const listener = (_e: unknown, payload: Events[E]): void => cb(payload)
    ipcRenderer.on(event, listener)
    return () => void ipcRenderer.removeListener(event, listener)
  }
}

const api: YokuyoApi = {
  platform: process.platform,
  pathForFile: (file) => webUtils.getPathForFile(file),
  settings: remote('settings', ['get', 'set']),
  dialogs: remote('dialogs', ['pickMedia', 'pickSubtitles', 'pickFolder', 'pickExecutable']),
  library: {
    ...remote('library', ['list', 'get', 'update', 'remove', 'addSample', 'scanFolder', 'importLocal', 'showInFolder', 'findAgain']),
    onChange: on('library:change'),
  },
  youtube: remote('youtube', ['probe', 'download', 'fetchSubtitles']),
  jobs: { ...remote('jobs', ['list', 'cancel', 'retry', 'dismiss']), onChange: on('jobs:change') },
  subtitles: remote('subtitles', ['cues', 'addFiles', 'saveCues', 'setOffset', 'saveReadings', 'remove', 'restore', 'saveFile', 'showFile']),
  signs: remote('signs', ['list', 'draw']),
  analysis: remote('analysis', ['load', 'save']),
  takes: { ...remote('takes', ['save', 'list', 'remove']), onChange: (cb) => on('takes:change')(() => cb()) },
  tools: { ...remote('tools', ['status', 'installYtdlp']), onProgress: on('tools:progress') },
  whisper: { ...remote('whisper', ['status', 'install', 'cancelInstall', 'remove', 'transcribe', 'hear']), onProgress: on('whisper:progress') },
  voice: { ...remote('voice', ['status', 'install', 'cancelInstall', 'remove', 'read', 'say', 'word', 'sentence', 'sayWord']), onProgress: on('voice:progress') },
  asbplayer: { ...remote('asbplayer', ['status', 'videos', 'lines', 'position', 'take', 'mined', 'takeMined']), onChange: on('asbplayer:change') },
  lessons: remote('lessons', ['answers', 'save']),
  speakers: { ...remote('speakers', ['list', 'add', 'update', 'remove']), onChange: on('speakers:change') },
  dictionaries: { ...remote('dictionaries', ['list', 'add', 'cancelAdd', 'enable', 'move', 'remove', 'define', 'lookup', 'search', 'known', 'glosses']), onChange: on('dictionaries:change'), onProgress: on('dictionaries:progress') },
  books: { ...remote('books', ['list', 'read', 'decode', 'save', 'forget', 'chapter', 'update', 'remove', 'search', 'words', 'saveWords']), onChange: on('books:change') },
  pictures: { ...remote('pictures', ['list', 'save', 'remove', 'restore', 'clipboard', 'fetch', 'search', 'auto', 'notThis', 'openWeb', 'placeWeb', 'goWeb', 'backWeb', 'closeWeb']), onChange: on('pictures:change'), onWeb: on('pictures:web') },
  recordings: remote('recordings', ['find']),
  review: remote('review', ['log', 'save']),
  looped: remote('looped', ['log', 'save']),
  wordTries: remote('wordTries', ['list', 'save']),
  playlist: remote('playlist', ['list', 'save']),
  anki: { ...remote('anki', ['ping', 'decks', 'noteTypes', 'fields', 'suggestFields', 'send', 'preview', 'about', 'stills', 'undo', 'setUp', 'check', 'waiting', 'sendWaiting', 'dropWaiting', 'show', 'find', 'findAll']), onChange: on('anki:change') },
  known: { ...remote('known', ['words', 'status', 'mark', 'link', 'importAsb', 'forgetAsb', 'readList', 'addList', 'undoList', 'forgetList', 'refreshAnki']), onChange: on('known:change') },
  jellyfin: { ...remote('jellyfin', ['status', 'signIn', 'quickStart', 'quickWait', 'quickStop', 'signOut', 'home', 'browse', 'open', 'prepare', 'report', 'sound']), onChange: on('jellyfin:change') },
  jimaku: { ...remote('jimaku', ['status', 'setKey', 'forgetKey', 'find', 'files', 'add', 'auto']), onChange: on('jimaku:change') },
  updates: { ...remote('updates', ['status', 'check', 'skip', 'install', 'cancel', 'restart']), onChange: on('updates:change') },
  ...remote('app', ['openExternal', 'about']),
}

contextBridge.exposeInMainWorld('yokuyo', api)
