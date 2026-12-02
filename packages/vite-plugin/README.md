# vite-plugin-pocketrepro

**Report mobile web bugs from a real phone and get an actionable Markdown (`bug.md`) and JSON (`bug.json`) report on your PC.**

`vite-plugin-pocketrepro` is an opt-in Vite 8 development plugin. Start Vite in mobile mode on a trusted private network, scan the one-time QR code on your phone, reproduce the bug, review the evidence, and save `bug.md` + `bug.json` locally under `.pocketrepro/reports/<id>/`.

- **Opt-in dev only:** activates only in `serve` with `--mode mobile` or `--mode mobile-fixed`. Zero client code or routes in `vite build`.
- **One-time QR pairing:** 2-minute one-time pairing codes, 30-minute in-memory sessions, and **P** + **Enter** terminal refresh.
- **Privacy by default:** allowlisted route aliases and action aliases only; excludes form values, DOM text, cookies, auth headers, query strings, fragments, and secrets.
- **Silent bugs supported:** captures uncaught JavaScript errors and also reports visual or unresponsive UI bugs with no thrown exception.

## Install

Requires Vite `^8.0.0` and Node.js `^20.19.0 || >=22.12.0`.

```bash
pnpm add -D vite-plugin-pocketrepro
```

```bash
npm install -D vite-plugin-pocketrepro
```

## Configure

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

Mark interactive controls with approved aliases such as `data-action-alias="review-request"`, and add `**/.pocketrepro/reports/` to your `.gitignore`.

## Run mobile mode

Start Vite using your PC's private IPv4 address (`10.0.0.0/8`, `172.16.0.0/12`, or `192.168.0.0/16`) on a trusted local network:

```powershell
$demoIp = Read-Host 'Private IPv4 address of the PC'
pnpm exec vite --mode mobile --host $demoIp
```

Scan the printed QR code on your phone, reproduce the issue, tap **Report**, review your steps and notes, and tap **Send to PC**.

## Documentation & examples

Full documentation, Windows 11 network troubleshooting, and runnable examples live in the [PocketRepro GitHub repository](https://github.com/Jesus-engineer/PocketRepro).

## License

[MIT](LICENSE)
