import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  browsers, controlTypes, describeClick, errorTypes, evidenceWindowMs, isLocalFile,
  maxClicks, maxDescription, maxErrorMessage, maxErrors, maxTitle, sanitizeErrorMessage, sessionLifetimeMs,
  type BrowserInfo, type CaptureOptions, type Click, type Draft, type Evidence, type Exception,
} from './protocol.js'

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function fields(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0
}

function member<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && values.some((entry) => entry === value)
}

function knownRoute(value: unknown, aliases: readonly string[]): value is string | null {
  return value === null || member(aliases, value)
}

function readBrowser(value: unknown): BrowserInfo | undefined {
  if (!object(value) || !fields(value, ['family', 'major']) || !member(browsers, value.family)) return
  if (value.major === undefined) return { family: value.family }
  if (integer(value.major, 1, 9999) && value.family !== 'Unknown') return { family: value.family, major: value.major }
}

function readClick(data: Record<string, unknown>, tMs: number, options: CaptureOptions): Click | undefined {
  if (!knownRoute(data.route, options.routeAliases)) return
  const common = { kind: 'click' as const, tMs, route: data.route }
  if (fields(data, ['kind', 'tMs', 'route', 'action']) && member(options.actionAliases, data.action)) {
    return { ...common, action: data.action }
  }
  if (fields(data, ['kind', 'tMs', 'route', 'control']) && member(controlTypes, data.control)) {
    return { ...common, control: data.control }
  }
}

function readException(data: Record<string, unknown>, tMs: number): Exception | undefined {
  if (!fields(data, ['kind', 'tMs', 'errorType', 'location', 'message']) || !member(errorTypes, data.errorType)) return
  const event: Exception = { kind: 'error', tMs, errorType: data.errorType }
  if (data.location !== undefined) {
    const { location } = data
    if (!object(location) || !fields(location, ['file', 'line']) ||
        typeof location.file !== 'string' || !isLocalFile(location.file) || !integer(location.line, 1, 1_000_000)) return
    event.location = { file: location.file, line: location.line }
  }
  if (data.message !== undefined) {
    if (!text(data.message, maxErrorMessage)) return
    event.message = sanitizeErrorMessage(data.message)
  }
  return event
}

export function readDraft(input: unknown, captureId: string, options: CaptureOptions): Draft | undefined {
  if (!object(input) || !fields(input, [
    'schemaVersion', 'captureId', 'capturedAtMs', 'route', 'viewport', 'browser', 'title', 'observed', 'expected', 'events',
  ])) return
  const { schemaVersion, capturedAtMs, route, viewport, title, observed, expected } = input
  if (schemaVersion !== 1 || input.captureId !== captureId || !integer(capturedAtMs, 0, sessionLifetimeMs) ||
      !knownRoute(route, options.routeAliases) || !text(title, maxTitle) ||
      !text(observed, maxDescription) || !text(expected, maxDescription)) return
  if (!object(viewport) || !fields(viewport, ['width', 'height', 'dpr']) ||
      !integer(viewport.width, 1, 100_000) || !integer(viewport.height, 1, 100_000) ||
      typeof viewport.dpr !== 'number' || !Number.isFinite(viewport.dpr) || viewport.dpr <= 0 || viewport.dpr > 100) return
  const browser = readBrowser(input.browser)
  if (!browser || !Array.isArray(input.events) || input.events.length > maxClicks + maxErrors) return

  const events: Evidence[] = []
  let previous = Math.max(0, capturedAtMs - evidenceWindowMs)
  let clicks = 0
  let errors = 0
  for (const data of input.events) {
    if (!object(data) || !integer(data.tMs, previous, capturedAtMs)) return
    const event = data.kind === 'click' ? readClick(data, data.tMs, options) :
      data.kind === 'error' ? readException(data, data.tMs) : undefined
    if (!event) return
    if (event.kind === 'click' ? ++clicks > maxClicks : ++errors > maxErrors) return
    events.push(event)
    previous = event.tMs
  }

  return {
    schemaVersion, captureId, capturedAtMs, route,
    viewport: { width: viewport.width, height: viewport.height, dpr: viewport.dpr }, browser,
    title: title.trim(), observed: observed.trim(), expected: expected.trim(), events,
  }
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^_`{|}~-]/g, '\\$&')
}

function renderReport(draft: Draft, reportId: string, savedAt: string) {
  const { schemaVersion, route, viewport, browser, title, observed, expected, events } = draft
  const steps = events.filter((event): event is Click => event.kind === 'click').map(describeClick)
  const json = { schemaVersion, reportId, savedAt, route, viewport, browser, title, observed, expected, steps, events }
  const exceptions = events.filter((event): event is Exception => event.kind === 'error')
  const markdown = [
    `# ${escapeMarkdown(title)}`, '', '## Environment', '',
    '- Route: ' + (route ? '`' + route + '`' : 'Unclassified route'),
    `- Browser: ${browser.family}${browser.major ? ` ${browser.major}` : ''}`,
    `- Viewport: ${viewport.width} × ${viewport.height} CSS px, DPR ${viewport.dpr}`,
    '', '## Steps to reproduce', '',
    ...(steps.length ? steps.map((step, index) => `${index + 1}. ${escapeMarkdown(step)}`) : ['No interactions were recorded.']),
    '', '## What happened', '', escapeMarkdown(observed),
    '', '## What was expected', '', escapeMarkdown(expected),
    '', '## Evidence captured', '',
    ...(exceptions.length ? exceptions.map(({ tMs, errorType, location, message }) =>
      `- +${tMs} ms · \`${errorType}\`` +
      (location ? ' · `' + location.file + ':' + location.line + '`' : '') +
      (message ? ' · ' + escapeMarkdown(message) : ''),
    ) : ['The browser did not report an exception.']),
    '',
  ].join('\n')
  return { json, markdown }
}

export type SaveResult = { status: 200 | 201; reportId: string } | { status: 409 }
export type LinkedDirectory = '.pocketrepro' | '.pocketrepro/reports'

export class LinkedReportDirectoryError extends Error {
  constructor(readonly directory: LinkedDirectory) {
    super(`PocketRepro refuses to save reports because ${directory} is a symbolic link or junction.`)
    this.name = 'LinkedReportDirectoryError'
  }
}

async function rejectLinkedDirectory(path: string, directory: LinkedDirectory): Promise<void> {
  try {
    const stats = await lstat(path)
    if (!stats.isSymbolicLink()) return
  } catch (error) {
    if (object(error) && error.code === 'ENOENT') return
    throw error
  }
  throw new LinkedReportDirectoryError(directory)
}

export function createReportStore(root: string, now = Date.now, write = writeFile) {
  const reportRoot = resolve(root)
  const reportParent = dirname(reportRoot)
  const saves = new Map<string, { fingerprint: string; expiresAt: number; promise: Promise<string> }>()

  async function writeReport(draft: Draft): Promise<string> {
    await rejectLinkedDirectory(reportParent, '.pocketrepro')
    await rejectLinkedDirectory(reportRoot, '.pocketrepro/reports')
    const id = randomUUID()
    const report = renderReport(draft, id, new Date(now()).toISOString())
    await mkdir(reportRoot, { recursive: true })
    const staging = await mkdtemp(join(reportRoot, '.pending-'))
    try {
      await write(join(staging, 'bug.md'), report.markdown, 'utf8')
      await write(join(staging, 'bug.json'), JSON.stringify(report.json, null, 2) + '\n', 'utf8')
      await rename(staging, join(reportRoot, id))
      return id
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }

  return async (draft: Draft, expiresAt: number): Promise<SaveResult> => {
    for (const [id, entry] of saves) {
      if (entry.expiresAt <= now()) saves.delete(id)
    }
    const fingerprint = createHash('sha256').update(JSON.stringify(draft)).digest('hex')
    const prior = saves.get(draft.captureId)
    if (prior) {
      if (prior.fingerprint !== fingerprint) return { status: 409 }
      return { status: 200, reportId: await prior.promise }
    }

    const promise = writeReport(draft)
    saves.set(draft.captureId, { fingerprint, expiresAt, promise })
    try {
      return { status: 201, reportId: await promise }
    } catch (error) {
      saves.delete(draft.captureId)
      throw error
    }
  }
}
