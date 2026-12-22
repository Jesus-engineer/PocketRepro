# PocketRepro

![PocketRepro turns a bug captured on an Android phone into bug.md and bug.json on the PC.](docs/assets/pocketrepro-banner.jpg)

[![npm](https://img.shields.io/npm/v/vite-plugin-pocketrepro)](https://www.npmjs.com/package/vite-plugin-pocketrepro)
[![Release](https://img.shields.io/github/v/release/Jesus-engineer/PocketRepro?label=release)](https://github.com/Jesus-engineer/PocketRepro/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Vite 8](https://img.shields.io/badge/vite-8-646CFF.svg)](https://vite.dev/)
[![Node >=20.19](https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933.svg)](https://nodejs.org/)

**Report mobile web bugs from a real phone and get an actionable Markdown and JSON report on your PC.**

PocketRepro is an opt-in Vite 8 development plugin built for the moments a bug shows up on a real phone and someone says *"the button just stayed loading."* Scan a one-time QR code, reproduce the bug, review the captured steps and error before sending, and PocketRepro writes `bug.md` and `bug.json` straight to your local project—ready for a teammate or a coding agent.

## How it works

1. **Start mobile dev mode** on a private network IP. Vite prints a one-time QR code in the terminal.
2. **Scan and reproduce** the bug on your phone. PocketRepro records approved route aliases, viewport, browser, action clicks, and uncaught JavaScript errors in memory.
3. **Review before sending.** Tap **Report**, add what happened and what you expected, remove unwanted steps, or pause/discard capture. Error messages are opt-in.
4. **Save locally.** Tap **Send to PC** to write `bug.md` and `bug.json` atomically under `.pocketrepro/reports/<id>/` with zero impact on production builds.


8-second demo (MP4): scan the QR, reproduce the bug on the phone, review the draft, and get `bug.md` and `bug.json` on the PC.

https://github.com/user-attachments/assets/b3b11425-a1f7-4ce7-8559-84ba1ca427d5

## What PocketRepro generates

Every confirmed report saves two files from the same reviewed draft under `.pocketrepro/reports/<id>/`:

```markdown
# Registration stalls

## Environment

- Route: `/incidents`
- Browser: Chrome 142
- Viewport: 393 × 852 CSS px, DPR 2.75

## Steps to reproduce

1. Tap select incident
2. Tap submit incident

## What happened

The button stayed on Registering and no ticket appeared

## What was expected

Ticket INC-1042 should appear

## Evidence captured

- +1840 ms · `TypeError` · `src/incident.ts:12`
```

<details>
<summary>View matching <code>bug.json</code> (schemaVersion: 1)</summary>

```json
{
  "schemaVersion": 1,
  "reportId": "00000000-0000-4000-8000-000000000001",
  "savedAt": "2026-11-29T18:00:00.000Z",
  "route": "/incidents",
  "viewport": { "width": 393, "height": 852, "dpr": 2.75 },
  "browser": { "family": "Chrome", "major": 142 },
  "title": "Registration stalls",
  "observed": "The button stayed on Registering and no ticket appeared",
  "expected": "Ticket INC-1042 should appear",
  "steps": ["Tap select incident", "Tap submit incident"],
  "events": [
    { "kind": "click", "tMs": 620, "route": "/incidents", "action": "select-incident" },
    { "kind": "click", "tMs": 1820, "route": "/incidents", "action": "submit-incident" },
    { "kind": "error", "tMs": 1840, "errorType": "TypeError", "location": { "file": "src/incident.ts", "line": 12 } }
  ]
}
```

</details>

Silent and visual bugs (no JavaScript exception thrown) are also supported—the report records `"The browser did not report an exception."` alongside your reviewed steps and notes. See the [purchase request example](examples/silent-action/README.md) or the [manual Android report](bug.md).

## Built for local privacy and safety

- **Opt-in dev only:** activates strictly in `serve` development with `--mode mobile` or `--mode mobile-fixed`. Production builds (`vite build`) contain zero PocketRepro code or routes.
- **One-time QR pairing:** codes expire in 2 minutes, redeem once, and can be regenerated from the terminal with **P**, then **Enter**. Sessions live in memory for 30 minutes.
- **Strict allowlist capture:** excludes form values, DOM text, cookies, auth headers, HTTP bodies, query strings, fragments, and secrets.
- **Safe local storage:** validates payloads strictly (64 KiB cap, origin check, idempotent retries), blocks HTTP access (`404`) to `.pocketrepro/reports/`, and keeps reports out of Git. [Report requirements](https://github.com/Jesus-engineer/PocketRepro/issues/3)
- **Request limit:** accepts up to 30 POST requests per minute from each client address across pairing, activation, and reports.
- **No linked report folders:** refuses to save when `.pocketrepro` or `.pocketrepro/reports` is a symbolic link or Windows junction, and names the folder in the Vite terminal.

## Quick start

1. **Requirements:** Vite 8, Node.js `^20.19.0 || >=22.12.0`, an app served at the root of its origin, and PC and phone on the same trusted private network (tested on Windows 11 + Chrome on Android).

2. **Install** with npm or pnpm:

   ```bash
   npm install -D vite-plugin-pocketrepro
   ```

   ```bash
   pnpm add -D vite-plugin-pocketrepro
   ```

3. **Configure Vite.** Add `pocketRepro({ route: '/' })` to the existing `plugins` array in `vite.config.ts` (or `vite.config.js`). `route` is the page that opens after pairing and is included in the approved paths.

   ```ts
   import { defineConfig } from 'vite'
   import { pocketRepro } from 'vite-plugin-pocketrepro'

   export default defineConfig({
     plugins: [
       // your existing plugins
       pocketRepro({ route: '/' }),
     ],
   })
   ```

4. **Ignore saved reports in Git.** Add `**/.pocketrepro/reports/` to `.gitignore`. Confirmed reports are saved under `.pocketrepro/reports/<id>/` in the Vite project directory.

5. **Start mobile mode** from the app directory.

   > Use mobile mode only on a network you trust, because `--host` exposes the Vite dev server, including the app's source files, to other devices on the local network. Stop Vite when finished.

   Find the PC's private IPv4 address (`10.0.0.0/8`, `172.16.0.0/12`, or `192.168.0.0/16`) with `ipconfig`. In PowerShell, enter it and check that `$pcIp` is not empty before continuing. If it is empty, PocketRepro does not start and shows `PocketRepro mobile mode requires a private IPv4 address`.

   ```powershell
   $pcIp = Read-Host 'Private IPv4 address of the PC'
   ```

   Start Vite with npm or pnpm:

   ```powershell
   npx.cmd vite --mode mobile --host $pcIp
   ```

   ```powershell
   pnpm.cmd exec vite --mode mobile --host $pcIp
   ```

6. **Scan and send a report.** Scan the QR within two minutes, reproduce the bug, tap **Report**, review the draft, and tap **Send to PC**. When saved, the phone shows `Report saved. ID:` and the terminal prints the report folder.

### Optional configuration

Add `routeAliases` to approve other paths or templates with a named segment such as `:id` (the report stores the matching alias), and `actionAliases` to record named actions on interactive controls marked with an approved alias such as `data-action-alias="review-request"`:

```ts
import { defineConfig } from 'vite'
import { pocketRepro } from 'vite-plugin-pocketrepro'

export default defineConfig({
  plugins: [
    pocketRepro({
      route: '/requests',
      routeAliases: ['/requests/:id'],
      actionAliases: ['review-request'],
    }),
  ],
})
```

### Troubleshooting

- Check that the PC and phone are on the same trusted private network.
- On Windows 11, set the network profile to **Private network** (`Get-NetConnectionProfile`).
- Allow Node.js in Windows Firewall on private networks only.
- If port `5173` is busy, choose another port explicitly with `--port` (for example, `--port 5180`).
- If the pairing code was used or has expired, press **P**, then **Enter**, in the Vite terminal for a fresh QR code.
- If the phone shows `Too many requests`, wait the number of seconds shown. While pairing, scan the QR code again. While sending a report, tap **Retry**; the draft is kept.
- If the terminal says that `.pocketrepro` or `.pocketrepro/reports` is a symbolic link or junction, remove the link itself, not the folder it points to, then tap **Retry** on the phone.

See the [demo guide](examples/incident-reporting/README.md#run-pocketrepro-mobile-development) for full Windows 11 network and pairing troubleshooting.

## Try the demo

The **IT incident reporting** demo at `/incidents` uses a fictional report to illustrate a reproducible bug. In broken mode, the button stays on **Registering...** and Chrome logs a `TypeError` in the console. Fixed mode shows ticket **INC-1042**.

On Windows, run these commands from the repository root with Node.js `^20.19.0 || >=22.12.0` and pnpm 11:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter vite-plugin-pocketrepro build
cd examples/incident-reporting
pnpm.cmd dev --host 127.0.0.1 --port 5173 --strictPort
```

Open `http://127.0.0.1:5173/incidents` in Chrome, select **Corporate email access**, and click **Register incident**. To pair a phone and send a report, follow the mobile steps in the [demo guide](examples/incident-reporting/README.md#run-pocketrepro-mobile-development).

## Compatibility and verification

**Requirements:** Vite 8 and Node.js `^20.19.0 || >=22.12.0`.

**Tested with v0.1.1:**

- **Physical phone:** Chrome 159 on Android and Windows 11 over a private local network, with Node.js 24.15.0 and Vite 8.4.5.
- **Automated checks (CI):** Chrome 159 on Linux, with Node.js 26.15.0 and Vite 8.3.8.

```powershell
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:browser
```

Run these commands at the repository root. Automated checks cover configuration, production build isolation, report validation, disk-failure retry, and four Playwright Chrome scenarios across both examples.

Physical Android runs verified both incident variants over direct IP, one-time QR pairing and recovery (fresh, used, and expired codes), and local report generation in both examples. [Manual Android report](bug.md) · [QR device verification](https://github.com/Jesus-engineer/PocketRepro/issues/11) · [Mobile reports verification](https://github.com/Jesus-engineer/PocketRepro/pull/15) · [v0.1 checklist](https://github.com/Jesus-engineer/PocketRepro/issues/19)

## Roadmap

Priorities after v0.1 depend on what the pilot shows.

- **v0.1 (current):** Android, Vite, QR pairing, draft review, and Markdown and
  JSON reports. The package is published; the pilot with other people is pending.
- **v0.2 (planned):** iPhone and Safari validation, and an optional image attachment.
- **v0.3 (planned):** an issue template and an optional `pocketrepro-triage` skill
  that reads the generated report.

## License

[MIT](LICENSE)
