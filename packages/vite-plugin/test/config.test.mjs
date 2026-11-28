import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveConfig } from 'vite'
import { pocketRepro } from '../dist/index.js'

const plugins = pocketRepro({ route: '/incidents' })
const resolve = (server, mode = 'mobile') => resolveConfig({ configFile: false, mode, plugins, server }, 'serve')

test('only enables the mobile client and endpoints in opt-in development', async () => {
  for (const [mode, command, preview] of [
    ['development', 'serve', false], ['fixed', 'serve', false], ['mobile', 'build', false],
    ['mobile-fixed', 'build', false], ['mobile', 'serve', true],
  ]) {
    const config = await resolveConfig({ configFile: false, mode, plugins }, command, 'development', 'development', preview)
    assert.ok(!config.plugins.some(({ name }) => name === 'pocketrepro'), mode)
  }
  const config = await resolve({}, 'development')
  assert.ok(config.server.fs.deny.includes('.env'))
  assert.ok(config.plugins.some(({ name }) => name === 'pocketrepro:protect-reports'))
})

test('selects a private interface, preserves explicit ports and refuses fallbacks', async () => {
  for (const [mode, host] of [
    ['mobile', '10.0.0.2'], ['mobile-fixed', '172.16.0.2'], ['mobile', '172.31.0.2'], ['mobile-fixed', '192.168.0.2'],
  ]) {
    const { server } = await resolve({ host }, mode)
    assert.deepEqual([server.host, server.port, server.strictPort], [host, 5173, true])
  }
  const { server } = await resolve({ host: '192.168.0.2', port: 5190 })
  assert.deepEqual([server.port, server.strictPort], [5190, true])

  for (const host of [undefined, true, 'localhost', '127.0.0.1', '0.0.0.0', '172.15.0.2', '172.32.0.2', '192.168.0.256']) {
    await assert.rejects(resolve({ host }), /private IPv4 address/)
  }
  for (const port of [0, 65536]) {
    await assert.rejects(resolve({ host: '192.168.0.2', port }), /fixed port/)
  }
})

test('accepts only local routes, route templates, and approved action labels', () => {
  assert.doesNotThrow(() => pocketRepro({ route: '/', routeAliases: ['/tickets/:id'], actionAliases: ['open-ticket'] }))
  for (const route of ['//other.example', '/foo/../bar', '/__pocketrepro/report', '/tickets?session=secret', '/:id']) {
    assert.throws(() => pocketRepro({ route }), /requires local route/)
  }
  assert.throws(() => pocketRepro({ route: '/', actionAliases: ['email@example.test'] }), /action aliases/)
})
