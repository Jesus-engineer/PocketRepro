# PocketRepro

![PocketRepro turns a bug captured on an Android phone into bug.md and bug.json on the PC.](docs/assets/pocketrepro-banner.jpg)

PocketRepro is a Vite development plugin that turns a bug seen on a phone into a Markdown report and a versioned JSON file on the PC. The tester pairs with a QR code, reproduces the bug, and reviews the evidence before sending it.

## Try the demo

The **IT incident reporting** demo at `/incidents` uses a fictional report to illustrate a reproducible bug. In broken mode, the button stays on **Registering...** and Chrome logs a `TypeError` in the console. Fixed mode shows ticket **INC-1042**.

On Windows, run these commands from the repository root with Node.js `^20.19.0 || >=22.12.0` and pnpm 11.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter vite-plugin-pocketrepro build
cd examples/incident-reporting
pnpm.cmd dev --host 127.0.0.1 --port 5173 --strictPort
```

Open `http://127.0.0.1:5173/incidents` in Chrome, select **Corporate email access**, and click **Register incident**. To pair a phone and send a report, follow the mobile steps in the demo guide. [Demo guide](examples/incident-reporting/README.md#run-pocketrepro-mobile-development)

## Use the plugin with another Vite app

Use the plugin with Vite 8 and an app served at the root of its origin. The workspace links the package into both examples. To try it outside this repository before publication, build the package and run `pnpm.cmd --filter vite-plugin-pocketrepro pack`. Install the resulting tarball as a development dependency in the other app.

```ts
import { defineConfig } from 'vite'
import { pocketRepro } from 'vite-plugin-pocketrepro'

export default defineConfig({
  plugins: [pocketRepro({
    route: '/requests',
    routeAliases: ['/requests/:id'],
    actionAliases: ['review-request'],
  })],
})
```

`route` is the page that opens after pairing and is included in the list of approved paths. Optional `routeAliases` allow other paths or templates with a named segment such as `:id`. The report stores the matching alias. Mark controls with an approved value such as `data-action-alias="review-request"`.

From the app directory, start Vite using a private IP on a trusted local network. For Windows 11 network profile (`Private network`), `ipconfig`, port selection, and Firewall troubleshooting, see the [mobile setup and network guide](examples/incident-reporting/README.md#run-pocketrepro-mobile-development).

```powershell
$demoIp = Read-Host 'Private IPv4 address of the PC'
pnpm.cmd exec vite --mode mobile --host $demoIp
```

Add `**/.pocketrepro/reports/` to the app's `.gitignore`. Confirmed reports are saved under `.pocketrepro/reports/<id>/` in the Vite project directory. PocketRepro excludes form values, cookies, full URLs, and other data outside the evidence schema. The tester can remove steps and choose whether to include an error message before sending. [Report requirements](https://github.com/Jesus-engineer/PocketRepro/issues/3)

## Verify

```powershell
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:browser
```

Run these commands at the repository root. Browser tests use installed Chrome with a mobile viewport on Windows. They verify pairing, report review and retry, and the report from the framework-free [purchase request example](examples/silent-action/README.md).

Physical Android runs on a private Windows 11 network verified both incident variants over direct IP, one-time QR pairing and recovery (fresh, used, and expired codes), and local report generation in both examples. [Manual Android report](bug.md) · [QR device verification](https://github.com/Jesus-engineer/PocketRepro/issues/11) · [Mobile reports verification](https://github.com/Jesus-engineer/PocketRepro/pull/15)
