import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build, resolveConfig } from 'vite'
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

test('keeps PocketRepro client and routes out of production build outputs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pocketrepro-build-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'index.html'), '<!doctype html><html><body><button data-action-alias="submit">Submit</button></body></html>')

  for (const mode of ['production', 'mobile']) {
    const outDir = join(root, `dist-${mode}`)
    await build({
      root, configFile: false, mode, logLevel: 'silent',
      plugins: pocketRepro({ route: '/requests', actionAliases: ['submit'] }),
      build: { outDir, emptyOutDir: true },
    })
    const files = await readdir(outDir, { recursive: true })
    assert.ok(files.includes('index.html'), mode)
    for (const file of files) {
      const fullPath = join(outDir, file)
      const content = await readFile(fullPath, 'utf8').catch(() => '')
      assert.doesNotMatch(content, /__pocketrepro|pocketrepro/i, `${mode}:${file}`)
    }
  }
})
