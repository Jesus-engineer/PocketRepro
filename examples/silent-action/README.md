# Purchase request example

This framework-free Vite app demonstrates reporting a button that gives no response. Use it after installing and building the workspace. [Setup](../../README.md#try-the-demo)

```powershell
cd examples/silent-action
$demoIp = Read-Host 'Private IPv4 address of the PC'
pnpm.cmd dev:mobile --host $demoIp
```

1. Scan the QR on the PC and open `/requests` in Chrome.
2. Enter a fictional request reference and tap **Review request**. The same form stays visible.
3. Tap **Report**, describe the expected review screen, and verify the preview says the browser did not report an exception.
4. Select **Send to PC** and open the two files in `.pocketrepro/reports/<id>/`. In a new tab, open the printed `/requests` URL and follow the Markdown steps to reproduce the silent bug.
