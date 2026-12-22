import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import type { Connect, Logger } from 'vite'
import {
  maxBodyBytes, namespace, pairPath, recovery, type CaptureOptions,
} from './protocol.js'
import { createRateLimiter } from './limit.js'
import { createReportStore, LinkedReportDirectoryError, readDraft } from './report.js'
import { createSessionStore } from './session.js'

const pairPage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pair with PocketRepro</title></head>
<body><main><h1>Pair with PocketRepro</h1>
<p role="status">Connecting to the PC…</p>
<noscript>Enable JavaScript and scan a new QR code to pair.</noscript>
</main><script type="module" src="${namespace}/pair.js"></script></body></html>`
const browserFiles = new Set(['pair.js', 'client.js', 'protocol.js', 'panel.js', 'capture.js'])

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function reply(res: ServerResponse, status: number, body: string, contentType: string) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

function json(res: ServerResponse, status: number, body: unknown) {
  reply(res, status, JSON.stringify(body), 'application/json; charset=utf-8')
}

async function requestJson(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Send JSON to PocketRepro.')
  }
  if (Number(req.headers['content-length']) > maxBytes) {
    req.resume()
    throw new HttpError(413, 'The request is too large.')
  }

  const raw = await new Promise<string>((resolveBody, rejectBody) => {
    let size = 0
    const chunks: Buffer[] = []
    function onData(chunk: Buffer) {
      size += chunk.length
      if (size > maxBytes) {
        req.removeListener('data', onData)
        req.resume()
        rejectBody(new HttpError(413, 'The request is too large.'))
        return
      }
      chunks.push(chunk)
    }
    req.on('data', onData)
    req.once('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')))
    req.once('error', rejectBody)
    req.once('aborted', () => rejectBody(new HttpError(400, 'The request was interrupted.')))
  })
  try {
    return JSON.parse(raw)
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.')
  }
}

function readCode(value: unknown): string {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 ||
      !('code' in value) || typeof value.code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(value.code)) {
    throw new HttpError(400, `This QR code is invalid. ${recovery}`)
  }
  return value.code
}

function token(req: IncomingMessage): string {
  return /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
}

export function mobileServer({
  origin, route, root, options, logger,
}: {
  origin: URL
  route: string
  root: string
  options: CaptureOptions
  logger: Logger
}) {
  const sessions = createSessionStore(route)
  const limiter = createRateLimiter()
  const reportRoot = resolve(root, '.pocketrepro', 'reports')
  const save = createReportStore(reportRoot)

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const path = (req.url ?? '').split('?', 1)[0]
    if (path !== namespace && !path.startsWith(namespace + '/')) {
      next()
      return
    }

    void handle(req, res, path).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof HttpError) {
        json(res, error.status, { message: error.message })
        return
      }
      if (error instanceof LinkedReportDirectoryError) {
        logger.error(
          `PocketRepro did not save the report: ${error.directory} is a symbolic link or junction. Remove the link, then tap Retry on the phone.`,
        )
      } else {
        logger.error('PocketRepro could not complete the request.')
      }
      json(res, 500, { message: 'The PC could not complete the request. Check the Vite terminal and try again.' })
    })
  }

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.headers.host !== origin.host) throw new HttpError(403, 'Open the connection link shown on the PC.')
    if (req.method === 'GET') {
      if (path === pairPath) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        reply(res, 200, pairPage, 'text/html; charset=utf-8')
        return
      }
      const file = path.slice(namespace.length + 1)
      if (browserFiles.has(file)) {
        const script = await readFile(new URL(file, import.meta.url), 'utf8')
        reply(res, 200, script, 'text/javascript; charset=utf-8')
        return
      }
    }
    if (req.method !== 'POST') throw new HttpError(404, 'PocketRepro route not found.')
    if (req.headers.origin !== origin.origin) throw new HttpError(403, 'This request must come from the paired page.')

    const limit = limiter.check(req.socket.remoteAddress)
    if (!limit.allowed) {
      req.resume()
      res.setHeader('Retry-After', String(limit.retryAfterSeconds))
      json(res, 429, { message: `Too many requests. Wait ${limit.retryAfterSeconds} seconds and try again.` })
      return
    }

    if (path === `${namespace}/session`) {
      const result = sessions.redeem(readCode(await requestJson(req, 1024)))
      if ('reason' in result) {
        throw new HttpError(401, `This QR code ${result.reason === 'used' ? 'has already been used' : 'has expired or is invalid'}. ${recovery}`)
      }
      json(res, 201, result.pairing)
      return
    }

    if (path === `${namespace}/activate`) {
      if (!sessions.activate(token(req))) throw new HttpError(401, `Your pairing session is unavailable. ${recovery}`)
      res.writeHead(204, { 'Cache-Control': 'no-store' }).end()
      return
    }

    if (path !== `${namespace}/report`) throw new HttpError(404, 'PocketRepro route not found.')
    const session = sessions.active(token(req))
    if (!session) throw new HttpError(401, `Your pairing session is unavailable. ${recovery}`)
    const input = await requestJson(req, maxBodyBytes)
    if (!sessions.active(token(req))) throw new HttpError(401, `Your pairing session is unavailable. ${recovery}`)
    const draft = readDraft(input, session.captureId, options)
    if (!draft) throw new HttpError(400, 'The report contains invalid fields.')
    const result = await save(draft, session.expiresAt)
    if (result.status === 409) throw new HttpError(409, 'A different report already exists for this session.')
    if (result.status === 201) {
      logger.info(`  PocketRepro saved  ${relative(root, resolve(reportRoot, result.reportId))}`)
    }
    json(res, result.status, { reportId: result.reportId })
  }

  return { middleware, issueCode: sessions.issue }
}
