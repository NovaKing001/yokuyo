/// <reference types="vite/client" />
import type { YokuyoApi } from '@shared/types'
declare global {
  interface Window { yokuyo: YokuyoApi }
}
export {}
