import type { Plugin } from 'vite'

const defaultMobilePort = 5173
const ipv4Pattern = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/

function isPrivateIPv4(host: unknown): host is string {
  if (typeof host !== 'string' || !ipv4Pattern.test(host)) return false

  const octets = host.split('.').map(Number)
  if (octets.some((octet) => octet > 255)) return false

  const [first, second] = octets
  return first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
}

export function pocketRepro({ route }: { route: string }): Plugin {
  return {
    name: 'pocketrepro',
    apply(_config, { command, mode, isPreview }) {
      return command === 'serve' && !isPreview && (mode === 'mobile' || mode === 'mobile-fixed')
    },
    config({ server }) {
      return { server: { port: server?.port ?? defaultMobilePort, strictPort: true } }
    },
    configResolved({ server: { host, port } }) {
      if (!isPrivateIPv4(host)) {
        throw new Error('PocketRepro mobile mode requires a private IPv4 address. Pass it with --host.')
      }

      if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('PocketRepro mobile mode requires a fixed port between 1 and 65535.')
      }
    },
    configureServer({ config, httpServer }) {
      const { host, port, https } = config.server
      const protocol = https ? 'https' : 'http'

      httpServer?.once('listening', () => {
        config.logger.info(`  PocketRepro mobile URL  ${protocol}://${host}:${port}${route}`)
      })
    },
  }
}
