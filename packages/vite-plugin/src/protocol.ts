export const namespace = '/__pocketrepro'
export const pairPath = `${namespace}/pair`
export const storageKey = 'pocketrepro.pending-session'
export const pairedTabKey = 'pocketrepro.paired-tab'
export const qrLifetimeMs = 120_000
export const sessionLifetimeMs = 30 * 60_000
export const evidenceWindowMs = 120_000
export const maxClicks = 25
export const maxErrors = 8
export const maxBodyBytes = 64 * 1024
export const maxTitle = 100
export const maxDescription = 500
export const maxErrorMessage = 200

export const recovery = 'Ask the PC operator to press P then Enter in the Vite terminal, then scan the new QR code.'
export const errorTypes = [
  'Error', 'TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'EvalError',
  'URIError', 'AggregateError', 'UnhandledRejection',
] as const
export const controlTypes = ['button', 'link', 'input', 'select', 'other'] as const
export const browsers = ['Chrome', 'Edge', 'Firefox', 'Safari', 'Unknown'] as const

export type BrowserInfo = { family: typeof browsers[number]; major?: number }
export type Viewport = { width: number; height: number; dpr: number }
export type Click = { kind: 'click'; tMs: number; route: string | null } & (
  { action: string } | { control: typeof controlTypes[number] }
)
export type Exception = {
  kind: 'error'
  tMs: number
  errorType: typeof errorTypes[number]
  location?: { file: string; line: number }
  message?: string
}
export type Evidence = Click | Exception

export type Draft = {
  schemaVersion: 1
  captureId: string
  capturedAtMs: number
  route: string | null
  viewport: Viewport
  browser: BrowserInfo
  title: string
  observed: string
  expected: string
  events: Evidence[]
}
export type Pairing = { token: string; captureId: string; expiresAt: number; route: string }
export type CaptureOptions = { routeAliases: readonly string[]; actionAliases: readonly string[] }

export function routeAlias(pathname: string, aliases: readonly string[]): string | null {
  const pathSegments = pathname.split('/')
  if (aliases.includes(pathname)) return pathname
  return aliases.find((alias) => {
    const segments = alias.split('/')
    return segments.length === pathSegments.length && segments.every((segment, index) =>
      segment.startsWith(':') ? Boolean(pathSegments[index]) : segment === pathSegments[index],
    )
  }) ?? null
}

export function describeClick(event: Click): string {
  return 'action' in event ? `Tap ${event.action.replaceAll('-', ' ')}` : `Tap a control (${event.control})`
}

export function isLocalFile(file: string): boolean {
  return file.length <= 160 && /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(file) &&
    /\.(?:[cm]?[jt]s|[jt]sx|vue|svelte|html)$/.test(file) &&
    file.split('/').every((part) => !part.startsWith('.') && part !== 'node_modules')
}

export function sanitizeErrorMessage(message: string): string {
  return message.replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|(?:blob|data|mailto):)[^\s"'<>]+/gi, '[URL omitted]')
    .trim().slice(0, maxErrorMessage)
}
