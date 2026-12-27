/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  readonly detail?: string
  constructor(message: string, detail?: string) {
    super(message)
    this.name = 'UserError'
    this.detail = detail
  }
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'CancelledError'
  }
}

export const isCancelled = (e: unknown): boolean =>
  e instanceof CancelledError || (e instanceof Error && e.name === 'AbortError')

/** Plain message for anything thrown, including Node's system errors. */
export function plainMessage(e: unknown): string {
  if (e instanceof UserError) return e.message
  const err = e as NodeJS.ErrnoException
  switch (err?.code) {
    case 'ENOSPC':
      return 'The disk is full. Free up some space and try again.'
    case 'EACCES':
    case 'EPERM':
      return `Yokuyo isn't allowed to open ${err.path ? `“${err.path}”` : 'that file'}. Check its permissions.`
    case 'ENOENT':
      return err.path ? `“${err.path}” can't be found.` : "That file can't be found."
    case 'EROFS':
      return 'That folder is read-only.'
  }
  return e instanceof Error ? e.message : String(e)
}

export const errorDetail = (e: unknown): string | undefined =>
  e instanceof UserError ? e.detail : e instanceof Error ? e.stack : undefined
