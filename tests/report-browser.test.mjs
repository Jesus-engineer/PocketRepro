import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink } from 'node:fs/promises'
import { createServer as createTcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from 'playwright'
import { createLogger, createServer } from 'vite'

const repo = fileURLToPath(new URL('../', import.meta.url))
const mobile = devices['Pixel 7']
let browser

before(async () => {
  browser = await chromium.launch({ channel: process.env.POCKETREPRO_BROWSER_CHANNEL ?? 'chrome' })
})
after(async () => { await browser?.close() })

async function portForTest() {
  const socket = createTcpServer()
  await new Promise((open, fail) => { socket.once('error', fail).listen(0, '127.0.0.1', open) })
  const port = socket.address().port
  await new Promise((done, fail) => socket.close((error) => error ? fail(error) : done()))
  return port
}

async function sample(t, example, port, mode = 'mobile') {
  const source = join(repo, 'examples', example)
  const root = await mkdtemp(join(tmpdir(), 'pocketrepro-browser-'))
  const isIncident = example === 'incident-reporting'
  const configFile = join(source, isIncident ? 'vite.config.ts' : 'vite.config.js')
  const logger = createLogger('silent')
  const logs = []
  let qrLink
  let refreshPairing
  logger.info = (message) => {
    logs.push(message)
    const match = /PocketRepro pairing link\s+(http:\/\/127\.0\.0\.1:\d+\/__pocketrepro\/pair#[\w-]+)/.exec(message)
    if (match) qrLink = match[1]
  }

  let vite
  t.after(async () => {
    await vite?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  })
  await cp(join(source, 'package.json'), join(root, 'package.json'))
  await cp(join(source, 'index.html'), join(root, 'index.html'))
  if (isIncident) {
    await cp(join(source, 'src'), join(root, 'src'), { recursive: true })
    await cp(join(source, '.env.mobile-fixed'), join(root, '.env.mobile-fixed'))
    await mkdir(join(root, 'node_modules'))
    for (const name of ['react', 'react-dom']) {
      const installed = await realpath(join(source, 'node_modules', name))
      await symlink(installed, join(root, 'node_modules', name), 'junction')
    }
  }
  const origin = `http://127.0.0.1:${port}`
  vite = await createServer({
    root, configFile, mode, customLogger: logger, cacheDir: join(root, '.vite-cache'),
    server: { host: '192.168.0.2', port, strictPort: true, fs: { allow: [root, repo] } },
    plugins: [{
      // Keep browser tests local after the production private-interface check.
      name: 'pocketrepro-test-loopback',
      enforce: 'post',
      configResolved(config) { config.server.host = '127.0.0.1' },
      configureServer: {
        order: 'pre',
        handler(server) {
          const bind = server.bindCLIShortcuts.bind(server)
          server.bindCLIShortcuts = (options) => {
            refreshPairing = options?.customShortcuts?.find(({ key }) => key === 'p')?.action
            bind(options)
          }
        },
      },
    }],
  })
  return {
    vite, root, origin, logs,
    get link() { assert.ok(qrLink, 'Vite printed the pairing link'); return qrLink },
    refreshQr() {
      assert.ok(refreshPairing, 'Vite registered the pairing shortcut')
      return refreshPairing(vite)
    },
    reports: join(root, '.pocketrepro', 'reports'),
  }
}

async function newContext(t) {
  const context = await browser.newContext(mobile)
  context.setDefaultTimeout(8_000)
  t.after(() => context.close())
  return context
}

async function pair(page, app, route) {
  await page.goto(app.link)
  await page.waitForURL(app.origin + route)
  await page.getByRole('button', { name: 'Report', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => sessionStorage.getItem('pocketrepro.pending-session')), null)
}

async function writeNotes(page, title, observed, expected) {
  await page.getByLabel('Title').fill(title)
  await page.getByLabel('What happened?').fill(observed)
  await page.getByLabel('What did you expect?').fill(expected)
}

async function savedId(page) {
  const text = await page.getByRole('status').filter({ hasText: 'Report saved. ID:' }).innerText()
  const id = /Report saved\. ID: ([\w-]+)/.exec(text)?.[1]
  assert.ok(id)
  return id
}

test('pairs, reviews the incident and retries a confirmed report without duplicating it', async (t) => {
  const port = await portForTest()
  const app = await sample(t, 'incident-reporting', port)
  await app.vite.listen()
  assert.ok(app.logs.some((entry) => entry.includes(app.origin + '/incidents')))
  const occupied = await sample(t, 'incident-reporting', port, 'mobile-fixed')
  await assert.rejects(occupied.vite.listen(), /already in use/)
  const context = await newContext(t)
  const page = await context.newPage()
  const startup = []
  page.on('pageerror', (error) => startup.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error') startup.push(message.text())
  })
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (response.status() >= 400) startup.push(`${response.status()} ${path}`)
  })
  await pair(page, app, '/incidents')
  await page.getByRole('heading', { name: 'IT incident reporting' }).waitFor().catch((error) => {
    throw new Error('The incident page did not load. ' + startup.join('\n'), { cause: error })
  })

  const used = await context.newPage()
  await used.goto(app.link)
  await used.getByRole('status').filter({ hasText: 'has already been used' }).waitFor()
  assert.ok((await used.getByRole('status').innerText()).includes('press P then Enter'))
  assert.equal(new URL(used.url()).hash, '')
  assert.equal(await used.getByRole('button', { name: 'Report', exact: true }).count(), 0)
  await app.refreshQr()
  await pair(used, app, '/incidents')
  await used.close()

  const report = page.getByRole('button', { name: 'Report', exact: true })
  await report.click()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('heading', { name: 'IT incident reporting' }).click()
  await report.click()
  assert.equal(await page.getByRole('button', { name: /Remove step/ }).count(), 0)
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.getByLabel('Title').fill('Discard this draft')
  await page.getByRole('button', { name: 'Discard' }).click()

  await page.evaluate(() => {
    history.replaceState(null, '', '/incidents?account=example-private-query#example-private-fragment')
    document.querySelector('[data-action-alias="select-incident"]').dispatchEvent(new Event('click', { bubbles: true }))
  })
  await page.getByRole('button', { name: 'Corporate email access' }).click()
  const exception = page.waitForEvent('pageerror')
  await page.getByRole('button', { name: 'Register incident' }).click()
  assert.match((await exception).message, /Could not register/)
  await page.getByRole('button', { name: 'Registering...' }).waitFor()
  await report.click()
  await page.getByRole('button', { name: 'Remove step: Tap select incident' }).click()
  assert.equal(await page.getByLabel('Title').inputValue(), '')
  await writeNotes(page, 'Registration stalls', 'The button stayed busy.', 'A ticket should appear.')
  await page.getByRole('button', { name: 'Close' }).click()
  await report.click()
  assert.equal(await page.getByLabel('Title').inputValue(), 'Registration stalls')
  assert.equal(await page.getByRole('checkbox', { name: /Include error message/ }).isChecked(), false)

  let confirmedBody
  let authorization
  await page.route('**/__pocketrepro/report', async (route) => {
    if (!confirmedBody) {
      const response = await route.fetch()
      assert.equal(response.status(), 201)
      confirmedBody = route.request().postData()
      authorization = route.request().headers().authorization
      await route.abort('failed')
      return
    }
    assert.equal(route.request().postData(), confirmedBody)
    await route.continue()
  })
  await page.getByRole('button', { name: 'Send to PC' }).click()
  await page.getByRole('status').filter({ hasText: 'could not be confirmed' }).waitFor()
  await page.getByRole('button', { name: 'Retry' }).click()
  const id = await savedId(page)
  assert.deepEqual(await readdir(app.reports), [id])
  assert.ok(app.logs.some((line) => line.includes('PocketRepro saved') && line.includes(id)))
  const saved = await readFile(join(app.reports, id, 'bug.json'), 'utf8')
  const markdown = await readFile(join(app.reports, id, 'bug.md'), 'utf8')
  const data = JSON.parse(saved)
  assert.deepEqual(data.steps, ['Tap submit incident'])
  assert.equal(data.route, '/incidents')
  assert.equal(data.events.find((event) => event.kind === 'error').errorType, 'TypeError')
  assert.equal(data.events.find((event) => event.kind === 'error').message, undefined)
  assert.doesNotMatch(saved + markdown, /example-private|Could not register the incident|captureId|authorization/i)

  const submit = (body, origin = app.origin) => fetch(app.origin + '/__pocketrepro/report', {
    method: 'POST', body, headers: { 'Content-Type': 'application/json', Origin: origin, Authorization: authorization },
  })
  assert.equal((await submit(confirmedBody, 'https://unrelated.example')).status, 403)
  assert.equal((await submit('x'.repeat(65_537))).status, 413)
  assert.equal((await submit(JSON.stringify({ ...JSON.parse(confirmedBody), cookies: ['private'] }))).status, 400)
  assert.equal((await submit(JSON.stringify({ ...JSON.parse(confirmedBody), title: 'Changed report' }))).status, 409)
  assert.equal((await fetch(`${app.origin}/.pocketrepro/reports/${id}/bug.md`)).status, 404)
  assert.equal((await fetch(app.origin + '/@fs/' + resolve(app.reports, id, 'bug.json').replaceAll('\\', '/'))).status, 404)
  await page.reload()
  await page.getByRole('status').filter({ hasText: 'Pair again to start a new report' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Report', exact: true }).count(), 0)
  await app.vite.close()

  const regular = await sample(t, 'incident-reporting', await portForTest(), 'development')
  await cp(app.reports, regular.reports, { recursive: true })
  await regular.vite.listen()
  assert.doesNotMatch(await (await fetch(regular.origin + '/incidents')).text(), /__pocketrepro\/client/)
  assert.equal((await fetch(`${regular.origin}/.pocketrepro/reports/${id}/bug.md`)).status, 404)
  const fixed = await sample(t, 'incident-reporting', await portForTest(), 'mobile-fixed')
  await fixed.vite.listen()
  const fixedPage = await context.newPage()
  await pair(fixedPage, fixed, '/incidents')
  await fixedPage.getByRole('button', { name: 'Corporate email access' }).click()
  await fixedPage.getByRole('button', { name: 'Register incident' }).click()
  await fixedPage.getByText('Incident registered. Ticket INC-1042').waitFor()
})

test('shows QR expiration and generates a silent report from a second Vite app', async (t) => {
  const clock = Date.now
  let offset = 0
  t.mock.method(Date, 'now', () => clock() + offset)
  const app = await sample(t, 'silent-action', await portForTest())
  await app.vite.listen()
  const expiredLink = app.link
  const context = await newContext(t)
  const page = await context.newPage()
  offset = 120_000
  try {
    await page.goto(expiredLink)
    await page.getByRole('status').filter({ hasText: 'has expired' }).waitFor()
    assert.ok((await page.getByRole('status').innerText()).includes('press P then Enter'))
    assert.equal(await page.getByRole('button', { name: 'Report', exact: true }).count(), 0)
  } finally {
    offset = 0
  }
  // Invoke the action registered for P then Enter in the Vite terminal.
  await app.refreshQr()
  assert.notEqual(app.link, expiredLink)
  await pair(page, app, '/requests')
  await page.getByLabel('Request reference').click()
  await page.getByLabel('Request reference').fill('private-form-value')
  await page.getByRole('button', { name: 'Review request' }).click()
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await page.getByText('The browser did not report an exception.').waitFor()
  await writeNotes(page, 'Review does nothing', 'The same form stayed visible.', 'A request summary should appear.')
  await page.getByRole('button', { name: 'Send to PC' }).click()
  const id = await savedId(page)
  const markdown = await readFile(join(app.reports, id, 'bug.md'), 'utf8')
  const json = await readFile(join(app.reports, id, 'bug.json'), 'utf8')
  assert.match(markdown, /Tap review request/)
  assert.match(markdown, /The browser did not report an exception/)
  assert.doesNotMatch(markdown + json, /private-form-value/)
  const replay = await context.newPage()
  await replay.goto(app.origin + '/requests')
  await replay.getByLabel('Request reference').fill('test')
  await replay.getByRole('button', { name: 'Review request' }).click()
  assert.equal(await replay.getByRole('heading', { name: 'Purchase request' }).isVisible(), true)
  assert.equal(await replay.getByText('A request summary').count(), 0)
})

test('shows the rate limit wait message and saves the same draft on retry', async (t) => {
  const app = await sample(t, 'incident-reporting', await portForTest())
  await app.vite.listen()
  const context = await newContext(t)
  const page = await context.newPage()
  await pair(page, app, '/incidents')
  await page.getByRole('button', { name: 'Corporate email access' }).click()
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await writeNotes(page, 'Rate limited draft', 'The first send was limited.', 'Retry should save the same draft.')

  let firstBody
  let attempts = 0
  await page.route('**/__pocketrepro/report', async (route) => {
    attempts += 1
    if (attempts === 1) {
      firstBody = route.request().postData()
      await route.fulfill({
        status: 429,
        contentType: 'application/json; charset=utf-8',
        headers: { 'Retry-After': '12' },
        body: JSON.stringify({ message: 'Too many requests. Wait 12 seconds and try again.' }),
      })
      return
    }
    assert.equal(route.request().postData(), firstBody)
    await route.continue()
  })

  await page.getByRole('button', { name: 'Send to PC' }).click()
  await page.getByRole('status').filter({ hasText: 'Too many requests. Wait 12 seconds and try again.' }).waitFor()
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  assert.equal(await retry.isEnabled(), true)
  assert.equal(await page.getByLabel('Title').inputValue(), 'Rate limited draft')
  assert.equal(await page.getByLabel('What happened?').inputValue(), 'The first send was limited.')
  assert.equal(await page.getByLabel('What did you expect?').inputValue(), 'Retry should save the same draft.')
  assert.equal(attempts, 1)

  await retry.click()
  const id = await savedId(page)
  assert.equal(attempts, 2)
  assert.deepEqual(await readdir(app.reports), [id])
  const saved = JSON.parse(await readFile(join(app.reports, id, 'bug.json'), 'utf8'))
  assert.equal(saved.title, 'Rate limited draft')
  assert.equal(saved.observed, 'The first send was limited.')
  assert.equal(saved.expected, 'Retry should save the same draft.')
})
