// @vitest-environment node

import { resolveConfig, type ServerOptions } from 'vite'
import { describe, expect, it } from 'vitest'
import { pocketRepro } from './pocketrepro.ts'

function resolveMobileConfig(server: ServerOptions, mode = 'mobile') {
  return resolveConfig({
    configFile: false,
    mode,
    plugins: [pocketRepro({ route: '/incidents' })],
    server,
  }, 'serve')
}

describe('PocketRepro mobile mode', () => {
  it.each([
    { mode: 'development', command: 'serve', preview: false },
    { mode: 'fixed', command: 'serve', preview: false },
    { mode: 'mobile', command: 'build', preview: false },
    { mode: 'mobile-fixed', command: 'build', preview: false },
    { mode: 'mobile', command: 'serve', preview: true },
  ] as const)('stays disabled in $mode ($command, preview=$preview)', async ({ mode, command, preview }) => {
    const plugin = pocketRepro({ route: '/incidents' })
    const config = await resolveConfig({
      configFile: false,
      mode,
      plugins: [plugin],
    }, command, 'development', 'development', preview)

    expect(config.plugins.map(({ name }) => name)).not.toContain(plugin.name)
  })

  it.each([
    ['mobile', '10.0.0.2'],
    ['mobile-fixed', '172.16.0.2'],
    ['mobile', '172.31.0.2'],
    ['mobile-fixed', '192.168.0.2'],
  ])('serves %s at private address %s and the default fixed port', async (mode, host) => {
    const config = await resolveMobileConfig({ host }, mode)

    expect(config.server).toMatchObject({ host, port: 5173, strictPort: true })
  })

  it('uses an explicitly selected port without allowing a fallback', async () => {
    const config = await resolveMobileConfig({ host: '192.168.0.2', port: 5190 })

    expect(config.server).toMatchObject({ port: 5190, strictPort: true })
  })

  it.each([
    undefined,
    true,
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '172.15.0.2',
    '172.32.0.2',
    '192.168.0.256',
  ])('rejects %s as a mobile host', async (host) => {
    await expect(resolveMobileConfig({ host })).rejects.toThrow(/private IPv4 address/i)
  })

  it.each([0, 65536])('rejects %s as a mobile port', async (port) => {
    await expect(resolveMobileConfig({ host: '192.168.0.2', port })).rejects.toThrow(/port/i)
  })
})
