import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { mobileServer } from '../dist/http.js'
import { createRateLimiter, maxRequestsPerWindow, rateLimitWindowMs } from '../dist/limit.js'

const options = { routeAliases: ['/incidents'], actionAliases: ['submit-incident'] }

async function startServer(t) {
  const root = await mkdtemp(join(tmpdir(), 'pocketrepro-limit-'))
  let middleware
  const server = createServer((req, res) => {
    middleware(req, res, () => {
      res.writeHead(404).end()
    })
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  })
  const { port } = server.address()
  const origin = new URL(`http://127.0.0.1:${port}`)
  const silent = () => {}
  const logger = {
    info: silent, warn: silent, warnOnce: silent, error: silent,
    clearScreen: silent, hasErrorLogged: () => false, hasWarned: false,
  }
  const app = mobileServer({ origin, route: '/incidents', root, options, logger })
  middleware = app.middleware
  return { origin, root, issueCode: app.issueCode }
}

function makeDraft(captureId) {
  return {
    schemaVersion: 1,
    captureId,
    capturedAtMs: 30,
    route: '/incidents',
    viewport: { width: 393, height: 852, dpr: 2 },
    browser: { family: 'Chrome', major: 142 },
    title: 'Registration stalls',
    observed: 'The button stayed busy.',
    expected: 'A ticket should appear.',
    events: [{ kind: 'click', tMs: 10, route: '/incidents', action: 'submit-incident' }],
  }
}

test('normal use never gets 429 across two pairing sessions from the same address', async (t) => {
  const { origin, issueCode } = await startServer(t)

  async function runSession() {
    const code = issueCode()
    const sessionRes = await fetch(new URL('/__pocketrepro/session', origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin.origin },
      body: JSON.stringify({ code }),
    })
    assert.equal(sessionRes.status, 201)
    const pairing = await sessionRes.json()

    const activateRes = await fetch(new URL('/__pocketrepro/activate', origin), {
      method: 'POST',
      headers: { Origin: origin.origin, Authorization: `Bearer ${pairing.token}` },
    })
    assert.equal(activateRes.status, 204)

    const body = JSON.stringify(makeDraft(pairing.captureId))
    const reportHeaders = {
      'Content-Type': 'application/json',
      Origin: origin.origin,
      Authorization: `Bearer ${pairing.token}`,
    }

    const reportRes = await fetch(new URL('/__pocketrepro/report', origin), {
      method: 'POST',
      headers: reportHeaders,
      body,
    })
    assert.equal(reportRes.status, 201)
    const first = await reportRes.json()

    const retryRes = await fetch(new URL('/__pocketrepro/report', origin), {
      method: 'POST',
      headers: reportHeaders,
      body,
    })
    assert.equal(retryRes.status, 200)
    const second = await retryRes.json()
    assert.equal(second.reportId, first.reportId)
  }

  await runSession()
  await runSession()
})

test('rejects excess POST requests with 429 and Retry-After without blocking GET pair', async (t) => {
  const { origin, root, issueCode } = await startServer(t)
  const validCode = issueCode()
  const wrongCode = validCode === 'A'.repeat(32) ? 'B'.repeat(32) : 'A'.repeat(32)

  for (let i = 0; i < maxRequestsPerWindow; i += 1) {
    const res = await fetch(new URL('/__pocketrepro/session', origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin.origin },
      body: JSON.stringify({ code: wrongCode }),
    })
    assert.equal(res.status, 401)
  }

  const limitedRes = await fetch(new URL('/__pocketrepro/session', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin.origin },
    body: JSON.stringify({ code: wrongCode }),
  })
  assert.equal(limitedRes.status, 429)
  const retryAfter = limitedRes.headers.get('retry-after')
  assert.match(retryAfter ?? '', /^\d+$/)
  const seconds = Number(retryAfter)
  assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 60)
  const limitedBody = await limitedRes.json()
  assert.equal(limitedBody.message, `Too many requests. Wait ${seconds} seconds and try again.`)

  const validRes = await fetch(new URL('/__pocketrepro/session', origin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin.origin,
      'X-Forwarded-For': '203.0.113.99',
    },
    body: JSON.stringify({ code: validCode }),
  })
  assert.equal(validRes.status, 429)

  await assert.rejects(readdir(join(root, '.pocketrepro', 'reports')), { code: 'ENOENT' })

  const pairRes = await fetch(new URL('/__pocketrepro/pair', origin))
  assert.equal(pairRes.status, 200)
})

test('limiter resets after the window, separates addresses, computes seconds left, and groups undefined under unknown', () => {
  let now = 10_000
  const limiter = createRateLimiter(() => now)

  for (let i = 0; i < maxRequestsPerWindow; i += 1) {
    assert.deepEqual(limiter.check('192.168.0.10'), { allowed: true })
  }
  assert.deepEqual(limiter.check('192.168.0.10'), { allowed: false, retryAfterSeconds: 60 })

  now = 10_000 + 15_200
  assert.deepEqual(limiter.check('192.168.0.10'), { allowed: false, retryAfterSeconds: 45 })

  now = 10_000 + 59_500
  assert.deepEqual(limiter.check('192.168.0.10'), { allowed: false, retryAfterSeconds: 1 })
  assert.deepEqual(limiter.check('192.168.0.11'), { allowed: true })

  now = 10_000 + rateLimitWindowMs
  assert.deepEqual(limiter.check('192.168.0.10'), { allowed: true })

  now += rateLimitWindowMs * 2
  assert.deepEqual(limiter.check('192.168.0.12'), { allowed: true })
  assert.equal(limiter.size, 1)

  const unknownLimiter = createRateLimiter(() => now)
  for (let i = 0; i < 15; i += 1) {
    assert.deepEqual(unknownLimiter.check(undefined), { allowed: true })
    assert.deepEqual(unknownLimiter.check('unknown'), { allowed: true })
  }
  assert.deepEqual(unknownLimiter.check(undefined), { allowed: false, retryAfterSeconds: 60 })
  assert.deepEqual(unknownLimiter.check('unknown'), { allowed: false, retryAfterSeconds: 60 })
})
