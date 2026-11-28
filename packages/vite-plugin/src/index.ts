import QRCode from 'qrcode'
import type { Plugin } from 'vite'
import { mobileServer } from './http.js'
import { namespace, pairPath, qrLifetimeMs, type CaptureOptions } from './protocol.js'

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

export type PocketReproOptions = {
  route: string
  routeAliases?: readonly string[]
  actionAliases?: readonly string[]
}

const segment = /^[a-zA-Z0-9_-][a-zA-Z0-9_.~-]*$/
const parameter = /^:[a-zA-Z][a-zA-Z0-9_-]*$/

function isReportPath(path: string) {
  return path.replaceAll('\\', '/').toLowerCase().split('/')
    .some((part) => part.replace(/[. ]+$/, '') === '.pocketrepro')
}

function validAlias(route: string, parameters: boolean) {
  return route === '/' || (route.length <= 160 && route.startsWith('/') &&
    route !== namespace && !route.startsWith(namespace + '/') &&
    route.slice(1).split('/').every((part) => segment.test(part) || (parameters && parameter.test(part))))
}

export function pocketRepro({ route, routeAliases = [], actionAliases = [] }: PocketReproOptions): Plugin[] {
  if (!validAlias(route, false) || routeAliases.some((alias) => !validAlias(alias, true)) ||
      actionAliases.some((alias) => !/^[a-z][a-z0-9-]{0,63}$/.test(alias))) {
    throw new Error('PocketRepro requires local route paths and lowercase action aliases.')
  }
  const options: CaptureOptions = { routeAliases: [...new Set([route, ...routeAliases])], actionAliases: [...actionAliases] }

  const protectReports: Plugin = {
    name: 'pocketrepro:protect-reports',
    enforce: 'pre',
    apply(_config, { command, isPreview }) {
      return command === 'serve' && !isPreview
    },
    config() {
      return { server: { watch: { ignored: ['**/.pocketrepro/**'] } } }
    },
    load(id) {
      if (isReportPath(id.split('?', 1)[0])) this.error('PocketRepro reports are local files.')
    },
    configureServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        let path: string
        try {
          path = decodeURIComponent((req.url ?? '').split('?', 1)[0])
        } catch {
          res.writeHead(400).end()
          return
        }
        if (isReportPath(path)) {
          res.writeHead(404).end()
          return
        }
        next()
      })
    },
  }
  const mobile: Plugin = {
    name: 'pocketrepro',
    apply(_config, { command, mode, isPreview }) {
      return command === 'serve' && !isPreview && (mode === 'mobile' || mode === 'mobile-fixed')
    },
    config({ server }) {
      return { server: { port: server?.port ?? defaultMobilePort, strictPort: true } }
    },
    configResolved({ base, server: { host, port } }) {
      if (base !== '/') throw new Error('PocketRepro mobile mode requires the app to be served at the root of the origin.')
      if (!isPrivateIPv4(host)) {
        throw new Error('PocketRepro mobile mode requires a private IPv4 address. Pass it with --host.')
      }

      if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('PocketRepro mobile mode requires a fixed port between 1 and 65535.')
      }
    },
    transformIndexHtml() {
      return [{
        tag: 'script',
        attrs: {
          type: 'module',
          src: namespace + '/client.js',
          'data-pocketrepro': encodeURIComponent(JSON.stringify({ route, ...options })),
        },
        injectTo: 'head',
      }]
    },
    configureServer(server) {
      const { config, httpServer } = server
      if (!httpServer) throw new Error('PocketRepro mobile mode requires the Vite HTTP server.')
      const { host, port, https } = config.server
      const protocol = https ? 'https' : 'http'
      const origin = new URL(`${protocol}://${host}:${port}`)
      const { middleware, issueCode } = mobileServer({ origin, route, root: config.root, options, logger: config.logger })
      server.middlewares.use(middleware)

      async function printPairing() {
        const url = `${origin.origin}${pairPath}#${issueCode()}`
        const qr = await QRCode.toString(url, { type: 'terminal', small: true })
        config.logger.info(`\n${qr}\n  PocketRepro pairing link  ${url}\n` +
          `  Scan within ${qrLifetimeMs / 1000} seconds. Press P then Enter for a fresh QR code.\n`)
      }
      server.bindCLIShortcuts({
        customShortcuts: [{ key: 'p', description: 'print a fresh PocketRepro pairing QR code', action: printPairing }],
      })
      httpServer.once('listening', () => {
        config.logger.info(`  PocketRepro mobile URL  ${origin.origin}${route}`)
        void printPairing().catch(() => config.logger.error('PocketRepro could not display the pairing QR code.'))
      })
    },
  }
  return [protectReports, mobile]
}
