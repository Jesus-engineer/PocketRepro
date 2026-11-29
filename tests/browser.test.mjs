import assert from 'node:assert/strict'
import { createServer as createTcpServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { chromium, devices } from 'playwright'
import { createLogger, createServer } from 'vite'

const root = fileURLToPath(new URL('../examples/incident-reporting/', import.meta.url))

async function freePort() {
  const socket = createTcpServer()
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()))
  return port
}

test('pairs in Chrome and recovers from used and expired QR codes in the same tab', async (t) => {
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const logger = createLogger('silent')
  let pairingLink
  let printFreshCode
  logger.info = (message) => {
    const match = /PocketRepro pairing link\s+(http:\/\/127\.0\.0\.1:\d+\/__pocketrepro\/pair#[\w-]+)/.exec(message)
    if (match) pairingLink = match[1]
  }
  const clock = Date.now
  let clockOffset = 0
  t.mock.method(Date, 'now', () => clock() + clockOffset)

  const vite = await createServer({
    root, mode: 'mobile', customLogger: logger,
    server: { host: '192.168.0.2', port, strictPort: true },
    plugins: [{
      name: 'pocketrepro-test-loopback',
      enforce: 'post',
      // Exercise production validation before binding the test on loopback.
      configResolved(config) { config.server.host = '127.0.0.1' },
      configureServer: {
        order: 'pre',
        handler(server) {
          const bind = server.bindCLIShortcuts.bind(server)
          server.bindCLIShortcuts = (options) => {
            printFreshCode = options?.customShortcuts?.find(({ key }) => key === 'p')?.action
            bind(options)
          }
        },
      },
    }],
  })
  let browser
  t.after(async () => {
    await browser?.close()
    await vite.close()
  })
  await vite.listen()
  assert.ok(pairingLink, 'Vite should print the first pairing link')
  assert.ok(printFreshCode, 'Vite should register the pairing shortcut')

  browser = await chromium.launch({ channel: process.env.POCKETREPRO_BROWSER_CHANNEL ?? 'chrome' })
  const context = await browser.newContext(devices['Pixel 7'])
  context.setDefaultTimeout(8000)
  const page = await context.newPage()
  const report = page.getByRole('button', { name: 'Report', exact: true })

  async function pair(link) {
    await page.goto(link)
    await page.waitForURL(origin + '/incidents')
    await report.waitFor()
    assert.equal(await page.evaluate(() => sessionStorage.getItem('pocketrepro.pending-session')), null)
  }

  async function rejected(link, message) {
    await page.goto(link)
    await page.getByRole('status').filter({ hasText: message }).waitFor()
    assert.match(await page.getByRole('status').innerText(), /press P then Enter/)
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(await report.count(), 0)
  }

  const originalLink = pairingLink
  await pair(originalLink)
  await rejected(originalLink, 'has already been used')
  await printFreshCode(vite)
  assert.notEqual(pairingLink, originalLink)
  await pair(pairingLink)

  await printFreshCode(vite)
  const expiredLink = pairingLink
  clockOffset = 120_000
  await rejected(expiredLink, 'has expired or is invalid')
  clockOffset = 0

  await printFreshCode(vite)
  assert.notEqual(pairingLink, expiredLink)
  await pair(pairingLink)
})
