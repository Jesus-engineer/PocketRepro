# vite-plugin-pocketrepro

**Report mobile web bugs from a real phone and get an actionable Markdown (`bug.md`) and JSON (`bug.json`) report on your PC.**

`vite-plugin-pocketrepro` is an opt-in Vite 8 development plugin. Start Vite in mobile mode on a trusted private network, scan the one-time QR code on your phone, reproduce the bug, review the evidence, and save `bug.md` + `bug.json` locally under `.pocketrepro/reports/<id>/`.

- **Opt-in dev only:** activates only in `serve` with `--mode mobile` or `--mode mobile-fixed`. Zero client code or routes in `vite build`.
- **One-time QR pairing:** 2-minute one-time pairing codes, 30-minute in-memory sessions, and **P** + **Enter** terminal refresh.
- **Privacy by default:** allowlisted route aliases and action aliases only; excludes form values, DOM text, cookies, auth headers, query strings, fragments, and secrets.
- **Request limit:** accepts up to 30 POST requests per minute from each client address across pairing, activation, and reports.
- **No linked report folders:** refuses to save when `.pocketrepro` or `.pocketrepro/reports` is a symbolic link or Windows junction, and names the folder in the Vite terminal.
- **Silent bugs supported:** captures uncaught JavaScript errors and also reports visual or unresponsive UI bugs with no thrown exception.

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

See the [demo guide](https://github.com/Jesus-engineer/PocketRepro/blob/main/examples/incident-reporting/README.md#run-pocketrepro-mobile-development) for full Windows 11 network and pairing troubleshooting.

## Documentation & examples

Full documentation, Windows 11 network troubleshooting, and runnable examples live in the [PocketRepro GitHub repository](https://github.com/Jesus-engineer/PocketRepro).

## License

[MIT](LICENSE)
