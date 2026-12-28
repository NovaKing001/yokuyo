import { lazy } from 'react'
import type { ComponentType } from 'react'

/** A component whose code is only loaded when it is first shown. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const later = <K extends string, C extends ComponentType<any>>(load: () => Promise<Record<K, C>>, name: K) => lazy(async () => ({ default: (await load())[name] }))
