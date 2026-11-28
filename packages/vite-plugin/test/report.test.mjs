import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createReportStore, readDraft } from '../dist/report.js'
import { createSessionStore } from '../dist/session.js'
import { qrLifetimeMs, routeAlias, sessionLifetimeMs } from '../dist/protocol.js'

const options = { routeAliases: ['/incidents', '/tickets/:id'], actionAliases: ['submit-incident'] }
const click = { kind: 'click', tMs: 10, route: '/incidents', action: 'submit-incident' }
const draft = {
  schemaVersion: 1, captureId: 'capture', capturedAtMs: 30, route: '/incidents',
  viewport: { width: 393, height: 852, dpr: 2 }, browser: { family: 'Chrome', major: 142 },
  title: 'Registration stalls', observed: 'The button stayed busy.', expected: 'A ticket should appear.',
  events: [click, { kind: 'error', tMs: 20, errorType: 'TypeError', location: { file: 'src/incident.ts', line: 12 } }],
}

test('redeems and claims each QR once, then expires the session', () => {
  let now = 0
  const store = createSessionStore('/incidents', () => now)
  const code = store.issue()
  const { pairing } = store.redeem(code)
  assert.equal(pairing.route, '/incidents')
  assert.deepEqual(store.redeem(code), { reason: 'used' })
  assert.equal(store.active(pairing.token), undefined)
  assert.equal(store.activate(pairing.token), true)
  assert.equal(store.activate(pairing.token), false)
  assert.equal(store.active(pairing.token).captureId, pairing.captureId)
  const expiredCode = store.issue()
  now = qrLifetimeMs
  assert.deepEqual(store.redeem(expiredCode), { reason: 'expired' })
  now = sessionLifetimeMs
  assert.equal(store.active(pairing.token), undefined)
})

test('only keeps route aliases and checks strict fields, timestamps and limits', () => {
  assert.equal(routeAlias('/tickets/private-record-928', options.routeAliases), '/tickets/:id')
  assert.equal(routeAlias('/unknown', options.routeAliases), null)
  assert.deepEqual(readDraft(draft, draft.captureId, options), draft)
  assert.deepEqual(readDraft({ ...draft, route: null, events: [] }, draft.captureId, options).events, [])
  const errorWithUrl = { ...draft.events[1], message: 'Could not open https://example.test/?token=private' }
  const sanitized = readDraft({ ...draft, events: [errorWithUrl] }, draft.captureId, options)
  assert.equal(sanitized.events[0].message, 'Could not open [URL omitted]')

  for (const patch of [
    { cookies: ['private-data'] }, { captureId: 'another' }, { title: ' ' }, { title: 'a'.repeat(101) },
    { route: '/tickets/private-record-928' }, { viewport: { ...draft.viewport, email: 'private' } },
    { capturedAtMs: 150_000 }, { events: [{ ...click, action: 'unapproved' }] },
    { events: [{ ...click, value: 'private' }] }, { events: Array(26).fill(click) },
    { events: [{ ...draft.events[1], location: { file: '../private/key.txt', line: 1 } }] },
    { events: [{ ...draft.events[1], message: 'a'.repeat(201) }] },
    { events: Array(9).fill(draft.events[1]) }, { events: [...draft.events].reverse() },
  ]) {
    assert.equal(readDraft({ ...draft, ...patch }, draft.captureId, options), undefined, JSON.stringify(patch))
  }
})

test('saves reviewed files together and coalesces concurrent retries', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pocketrepro-store-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const reviewed = readDraft({ ...draft, title: '<tag> [test](example.test)' }, draft.captureId, options)
  const save = createReportStore(root, () => 0)
  const results = await Promise.all([save(reviewed, 1), save(reviewed, 1), save({ ...reviewed, expected: 'Different' }, 1)])
  const { reportId } = results[0]
  assert.deepEqual(results, [{ status: 201, reportId }, { status: 200, reportId }, { status: 409 }])
  assert.deepEqual(await readdir(root), [reportId])
  assert.deepEqual((await readdir(join(root, reportId))).sort(), ['bug.json', 'bug.md'])
  const json = JSON.parse(await readFile(join(root, reportId, 'bug.json'), 'utf8'))
  assert.equal(json.reportId, reportId)
  assert.equal(json.schemaVersion, 1)
  assert.equal(json.captureId, undefined)
  assert.equal(json.savedAt, '1970-01-01T00:00:00.000Z')
  assert.deepEqual(json.steps, ['Tap submit incident'])
  const markdown = await readFile(join(root, reportId, 'bug.md'), 'utf8')
  assert.ok(!markdown.includes('<tag>'))
  assert.match(markdown, /TypeError/)
})

test('retries after a disk failure and supports silent bugs', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'pocketrepro-retry-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const root = join(directory, 'reports')
  let interrupt = true
  const save = createReportStore(root, () => 0, (path, content, encoding) => {
    if (interrupt && path.endsWith('bug.json')) throw new Error('Simulated write failure')
    return writeFile(path, content, encoding)
  })
  const silent = { ...draft, events: [] }
  await assert.rejects(save(silent, 1), /Simulated write failure/)
  assert.deepEqual(await readdir(root), [])
  interrupt = false
  const { status, reportId } = await save(silent, 1)
  assert.equal(status, 201)
  const markdown = await readFile(join(root, reportId, 'bug.md'), 'utf8')
  assert.match(markdown, /The browser did not report an exception/)
})
