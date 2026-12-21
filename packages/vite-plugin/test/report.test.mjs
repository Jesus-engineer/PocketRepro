import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createReportStore, readDraft } from '../dist/report.js'
import { createSessionStore } from '../dist/session.js'
import { routeAlias, sessionLifetimeMs } from '../dist/protocol.js'

const options = { routeAliases: ['/incidents', '/tickets/:id'], actionAliases: ['submit-incident'] }
const click = { kind: 'click', tMs: 10, route: '/incidents', action: 'submit-incident' }
const draft = {
  schemaVersion: 1, captureId: 'capture', capturedAtMs: 30, route: '/incidents',
  viewport: { width: 393, height: 852, dpr: 2 }, browser: { family: 'Chrome', major: 142 },
  title: 'Registration stalls', observed: 'The button stayed busy.', expected: 'A ticket should appear.',
  events: [click, { kind: 'error', tMs: 20, errorType: 'TypeError', location: { file: 'src/incident.ts', line: 12 } }],
}

test('exposes the capture ID only while the report session is active', () => {
  let now = 0
  const store = createSessionStore('/incidents', () => now)
  const { pairing } = store.redeem(store.issue())

  assert.equal(store.active(pairing.token), undefined)
  assert.equal(store.activate(pairing.token), true)
  assert.equal(store.active(pairing.token).captureId, pairing.captureId)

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

test('rejects saving when .pocketrepro is a link and leaves its target empty', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pocketrepro-linked-parent-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const project = join(base, 'project')
  const target = join(base, 'outside')
  await mkdir(project)
  await mkdir(target)
  const dotDir = join(project, '.pocketrepro')
  await symlink(target, dotDir, 'junction')

  const save = createReportStore(join(dotDir, 'reports'), () => 0)
  await assert.rejects(save(draft, 1), (error) => {
    assert.match(error.message, /link/i)
    assert.ok(!error.message.includes(base))
    assert.ok(!error.message.includes(target))
    return true
  })
  assert.deepEqual(await readdir(target), [])
  assert.equal((await lstat(dotDir)).isSymbolicLink(), true)
})

test('rejects saving when reports is a link inside a real .pocketrepro directory', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pocketrepro-linked-reports-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const dotDir = join(base, 'project', '.pocketrepro')
  const target = join(base, 'project', 'inside-target')
  await mkdir(dotDir, { recursive: true })
  await mkdir(target, { recursive: true })
  const root = join(dotDir, 'reports')
  await symlink(target, root, 'junction')

  const save = createReportStore(root, () => 0)
  await assert.rejects(save(draft, 1), (error) => {
    assert.match(error.message, /link/i)
    assert.ok(!error.message.includes(base))
    assert.ok(!error.message.includes(target))
    return true
  })
  assert.deepEqual(await readdir(target), [])
  assert.equal((await lstat(root)).isSymbolicLink(), true)
})

test('allows retrying the same draft after a linked .pocketrepro directory is removed', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pocketrepro-linked-retry-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const project = join(base, 'project')
  const target = join(base, 'outside')
  await mkdir(project)
  await mkdir(target)
  const dotDir = join(project, '.pocketrepro')
  const root = join(dotDir, 'reports')
  await symlink(target, dotDir, 'junction')

  const save = createReportStore(root, () => 0)
  await assert.rejects(save(draft, 1), /link/i)
  assert.deepEqual(await readdir(target), [])

  await rm(dotDir, { recursive: true, force: true })
  const { status, reportId } = await save(draft, 1)
  assert.equal(status, 201)
  assert.equal((await lstat(dotDir)).isSymbolicLink(), false)
  assert.equal((await lstat(root)).isSymbolicLink(), false)
  assert.deepEqual((await readdir(join(root, reportId))).sort(), ['bug.json', 'bug.md'])
  assert.deepEqual(await readdir(target), [])
})

test('saves reports when the project directory is reached through a link', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pocketrepro-linked-project-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const realProject = join(base, 'real-project')
  const linkedProject = join(base, 'linked-project')
  await mkdir(realProject)
  await symlink(realProject, linkedProject, 'junction')

  const save = createReportStore(join(linkedProject, '.pocketrepro', 'reports'), () => 0)
  const { status, reportId } = await save(draft, 1)
  assert.equal(status, 201)
  assert.deepEqual(
    (await readdir(join(realProject, '.pocketrepro', 'reports', reportId))).sort(),
    ['bug.json', 'bug.md'],
  )
})
