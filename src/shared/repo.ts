import type { AboutApp } from './types'

/** Where Yokuyo lives. Everything that leads there goes by this one address. */
export const REPO = 'https://github.com/NovaKing001/yokuyo'
export const RELEASES = `${REPO}/releases`

/** Above 0 when `a` is the newer version, below 0 when `b` is. */
export function newerThan(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0)
  return 0
}

/** The forms in .github/ISSUE_TEMPLATE, with the fields Yokuyo can fill in. Everyone can read an issue, so only the version and the system go in. */
export function issueUrl(kind: 'bug' | 'idea', about?: AboutApp): string {
  const url = new URL(`${REPO}/issues/new`)
  url.searchParams.set('template', `${kind}.yml`)
  if (about) {
    url.searchParams.set('version', about.version)
    if (kind === 'bug') url.searchParams.set('system', [about.system, about.kernel, about.desktop].filter(Boolean).join(', '))
  }
  return url.href
}
