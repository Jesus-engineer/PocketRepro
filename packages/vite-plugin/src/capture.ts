import {
  errorTypes, evidenceWindowMs, isLocalFile, maxClicks, maxErrors, routeAlias, sanitizeErrorMessage,
  type BrowserInfo, type CaptureOptions, type Click, type Exception,
} from './protocol.js'

export function captureEvidence(host: HTMLElement, options: CaptureOptions) {
  let startedAt = performance.now()
  let paused = false
  const clicks: Click[] = []
  const errors: Exception[] = []
  const listeners = new AbortController()
  const timestamp = () => Math.floor(performance.now() - startedAt)
  const currentRoute = () => routeAlias(location.pathname, options.routeAliases)

  function remember<T extends { tMs: number }>(events: T[], event: T, max: number) {
    events.push(event)
    while (events.length > max || events[0].tMs < event.tMs - evidenceWindowMs) events.shift()
  }

  window.addEventListener('click', (event) => {
    const path = event.composedPath()
    if (paused || !event.isTrusted || path.includes(host)) return
    const elements = path.filter((item): item is Element => item instanceof Element)
    const common = { kind: 'click' as const, tMs: timestamp(), route: currentRoute() }
    const alias = elements
      .map((element) => element.getAttribute('data-action-alias'))
      .find((value) => value !== null && options.actionAliases.includes(value))
    if (alias) {
      remember(clicks, { ...common, action: alias }, maxClicks)
      return
    }
    const element = elements.find((entry) => entry.matches('button,[role="button"],a[href],input,textarea,select'))
    const tag = element?.tagName.toLowerCase()
    const control = tag === 'a' ? 'link' : tag === 'select' ? 'select' :
      tag === 'input' || tag === 'textarea' ? 'input' : element ? 'button' : 'other'
    remember(clicks, { ...common, control }, maxClicks)
  }, { capture: true, signal: listeners.signal })

  window.addEventListener('error', (event) => {
    if (paused || !event.isTrusted || !(event instanceof ErrorEvent)) return
    const errorType = errorTypes.find((type) => type === event.error?.name) ?? 'Error'
    const evidence: Exception = { kind: 'error', tMs: timestamp(), errorType }
    const message = sanitizeErrorMessage(event.message)
    if (message) evidence.message = message
    if (event.filename && event.lineno > 0) {
      try {
        const url = new URL(event.filename)
        const file = url.pathname.slice(1)
        if (url.origin === location.origin && isLocalFile(file)) evidence.location = { file, line: event.lineno }
      } catch {
        // Some environments give the browser a non-URL source name.
      }
    }
    remember(errors, evidence, maxErrors)
  }, { signal: listeners.signal })

  window.addEventListener('unhandledrejection', (event) => {
    if (paused || !event.isTrusted) return
    const error = event.reason instanceof Error ? event.reason : undefined
    const errorType = errorTypes.find((type) => type === error?.name) ?? 'UnhandledRejection'
    const message = error && sanitizeErrorMessage(error.message)
    remember(errors, { kind: 'error', tMs: timestamp(), errorType, ...(message ? { message } : {}) }, maxErrors)
  }, { signal: listeners.signal })

  return {
    snapshot() {
      const capturedAtMs = timestamp()
      return {
        capturedAtMs,
        route: currentRoute(),
        viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
        browser: browserInfo(),
        events: [...clicks, ...errors]
          .filter(({ tMs }) => tMs >= capturedAtMs - evidenceWindowMs)
          .sort((left, right) => left.tMs - right.tMs),
      }
    },
    togglePause() {
      paused = !paused
      return paused
    },
    reset() {
      paused = false
      startedAt = performance.now()
      clicks.length = 0
      errors.length = 0
    },
    stop() {
      listeners.abort()
    },
  }
}

function browserInfo(): BrowserInfo {
  const ua = navigator.userAgent
  const match = /EdgA?\/(\d+)/.exec(ua)
  if (match) return { family: 'Edge', major: Number(match[1]) }
  const chrome = /Chrome\/(\d+)/.exec(ua)
  if (chrome) return { family: 'Chrome', major: Number(chrome[1]) }
  const firefox = /Firefox\/(\d+)/.exec(ua)
  if (firefox) return { family: 'Firefox', major: Number(firefox[1]) }
  const safari = /Version\/(\d+).*Safari\//.exec(ua)
  if (safari) return { family: 'Safari', major: Number(safari[1]) }
  return { family: 'Unknown' }
}
