import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { mobileServer } from '../dist/http.js'

const options = { routeAliases: ['/incidents'], actionAliases: ['submit-incident'] }
const genericResponse = { message: 'The PC could not complete the request. Check the Vite terminal and try again.' }

async function startServer(t) {
  const base = await mkdtemp(join(tmpdir(), 'pocketrepro-http-'))
  const root = join(base, 'project')
  await mkdir(root)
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
    await rm(base, { recursive: true, force: true, maxRetries: 4 })
  })
  const { port } = server.address()
  const origin = new URL(`http://127.0.0.1:${port}`)
  const errors = []
  const silent = () => {}
  const logger = {
    info: silent,
    warn: silent,
    warnOnce: silent,
    error: (message) => { errors.push(message) },
    clearScreen: silent,
    hasErrorLogged: () => errors.length > 0,
    hasWarned: false,
  }
  const app = mobileServer({ origin, route: '/incidents', root, options, logger })
  middleware = app.middleware
  return { base, root, origin, issueCode: app.issueCode, errors }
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

async function pairAndActivate(origin, issueCode) {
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
  return pairing
}

async function sendReport(origin, token, body) {
  return fetch(new URL('/__pocketrepro/report', origin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin.origin,
      Authorization: `Bearer ${token}`,
    },
    body,
  })
}

test('logs the linked directory name and retry guidance, and saves after the link is removed', async (t) => {
  const dotServer = await startServer(t)
  const dotTarget = join(dotServer.base, 'outside-dot')
  await mkdir(dotTarget)
  const dotDir = join(dotServer.root, '.pocketrepro')
  await symlink(dotTarget, dotDir, 'junction')

  const dotPairing = await pairAndActivate(dotServer.origin, dotServer.issueCode)
  const dotBody = JSON.stringify(makeDraft(dotPairing.captureId))
  const dotRes = await sendReport(dotServer.origin, dotPairing.token, dotBody)
  assert.equal(dotRes.status, 500)
  assert.deepEqual(await dotRes.json(), genericResponse)
  assert.deepEqual(dotServer.errors, [
    'PocketRepro did not save the report: .pocketrepro is a symbolic link or junction. Remove the link, then tap Retry on the phone.',
  ])
  assert.deepEqual(await readdir(dotTarget), [])

  await rm(dotDir, { recursive: true, force: true })
  const retryRes = await sendReport(dotServer.origin, dotPairing.token, dotBody)
  assert.equal(retryRes.status, 201)
  const saved = await retryRes.json()
  assert.equal(typeof saved.reportId, 'string')
  assert.equal(dotServer.errors.length, 1)
  assert.deepEqual(await readdir(dotTarget), [])

  const reportsServer = await startServer(t)
  const reportsParent = join(reportsServer.root, '.pocketrepro')
  const reportsTarget = join(reportsServer.base, 'outside-reports')
  await mkdir(reportsParent)
  await mkdir(reportsTarget)
  await symlink(reportsTarget, join(reportsParent, 'reports'), 'junction')

  const reportsPairing = await pairAndActivate(reportsServer.origin, reportsServer.issueCode)
  const reportsBody = JSON.stringify(makeDraft(reportsPairing.captureId))
  const reportsRes = await sendReport(reportsServer.origin, reportsPairing.token, reportsBody)
  assert.equal(reportsRes.status, 500)
  assert.deepEqual(await reportsRes.json(), genericResponse)
  assert.deepEqual(reportsServer.errors, [
    'PocketRepro did not save the report: .pocketrepro/reports is a symbolic link or junction. Remove the link, then tap Retry on the phone.',
  ])
  assert.deepEqual(await readdir(reportsTarget), [])
})

test('keeps the generic log line and hides paths on other save failures', async (t) => {
  const { base, root, origin, issueCode, errors } = await startServer(t)
  await writeFile(join(root, '.pocketrepro'), 'regular file', 'utf8')

  const pairing = await pairAndActivate(origin, issueCode)
  const res = await sendReport(origin, pairing.token, JSON.stringify(makeDraft(pairing.captureId)))
  assert.equal(res.status, 500)
  const rawBody = await res.text()
  assert.deepEqual(JSON.parse(rawBody), genericResponse)
  assert.deepEqual(errors, ['PocketRepro could not complete the request.'])
  assert.ok(!errors[0].includes(base))
  assert.ok(!errors[0].includes(root))
  assert.ok(!rawBody.includes(base))
  assert.ok(!rawBody.includes(root))
})
