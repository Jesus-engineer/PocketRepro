# PocketRepro

PocketRepro is a local tool in development for testing websites on real phones and capturing evidence that someone else can use to reproduce a bug.

## Try the demo

The **IT incident reporting** demo at `/incidents` uses a fictional report to illustrate a reproducible bug. In broken mode, the button stays on **Registering...** and Chrome logs a `TypeError` in the console. Fixed mode shows ticket **INC-1042**.

On Windows, run these commands from the repository root with Node.js `^20.19.0 || >=22.12.0` and pnpm 11.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter vite-plugin-pocketrepro build
cd examples/incident-reporting
pnpm.cmd dev --host 127.0.0.1 --port 5173 --strictPort
```

Open `http://127.0.0.1:5173/incidents` in Chrome, select **Corporate email access**, and click **Register incident**. The demo guide explains how to see the error, test fixed mode, and repeat the test on Android. [Demo guide](examples/incident-reporting/README.md)

## Roadmap

1. Validated both modes in Chrome on a physical Android phone and reproduced the failure after reloading. [Manual Android report](bug.md) · [Android validation](https://github.com/Jesus-engineer/PocketRepro/issues/6)
2. Added an opt-in Vite mobile mode that serves `/incidents` on a trusted local network. [Mobile mode](https://github.com/Jesus-engineer/PocketRepro/issues/9) · [Setup guide](examples/incident-reporting/README.md#run-pocketrepro-mobile-development)
3. Validated one-time QR pairing and recovery on Windows and a physical Android phone. [QR pairing](https://github.com/Jesus-engineer/PocketRepro/issues/10) · [Device verification](https://github.com/Jesus-engineer/PocketRepro/issues/11)
4. Capture and review evidence, then save `bug.md` and `bug.json` on the PC. [v0.1 scope](https://github.com/Jesus-engineer/PocketRepro/issues/1)
