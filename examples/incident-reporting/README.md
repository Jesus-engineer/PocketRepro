# IT incident reporting

Use this demo to practice reproducing and documenting a bug while registering a fictional IT incident. Both modes use the same incident and the `/incidents` route.

## Test on Windows

Open PowerShell at the repository root. With Node.js `^20.19.0 || >=22.12.0` and pnpm 11, run these commands to start broken mode.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter vite-plugin-pocketrepro build
cd examples/incident-reporting
pnpm.cmd dev --host 127.0.0.1 --port 5173 --strictPort
```

1. Open `http://127.0.0.1:5173/incidents` in Chrome.
2. Select **Corporate email access** and click **Register incident**. The button becomes disabled and stays on **Registering...**.
3. Press **F12** and open the **Console** tab to see `Uncaught TypeError: Could not register the incident`. Reload the page to start over.

To test fixed mode, press **Ctrl+C** in PowerShell to stop the server, then run this command in the same window.

```powershell
pnpm.cmd dev:fixed --host 127.0.0.1 --port 5173 --strictPort
```

Reload `http://127.0.0.1:5173/incidents`, select the incident, and submit it again. The page shows **Incident registered. Ticket INC-1042**. To return to broken mode, stop the server and run `pnpm.cmd dev --host 127.0.0.1 --port 5173 --strictPort` again.

To check the layout at a phone-sized viewport in Chrome on the PC, open DevTools, press **Ctrl+Shift+M**, set the viewport to 393 × 852, and reload the page. Repeat the steps and check that the content fits without horizontal scrolling.

## Run PocketRepro mobile development

Connect the PC and the Android phone to the same trusted Wi-Fi network or personal hotspot. On Windows 11, check the network profile with `Get-NetConnectionProfile`. If it shows `Public` for a network you know and trust, open **Settings > Network & internet > Wi-Fi**, select the network, and choose **Private network**.

Run `ipconfig` on the PC and find the IPv4 address of the adapter connected to that network. Mobile mode requires an explicit private IPv4 address in the `10.0.0.0/8`, `172.16.0.0/12`, or `192.168.0.0/16` range. Install and build the plugin using the Windows setup above. Stop any running demo server, then run the following commands from the demo directory.

```powershell
$demoIp = Read-Host 'Private IPv4 address of the PC'
pnpm.cmd dev:mobile --host $demoIp
```

PocketRepro prints the incident URL, a one-time pairing link, and a QR code in the terminal. Scan the QR within two minutes. Chrome opens the incident page in the same tab and shows **Report** as the pairing indicator. Open the printed incident URL directly to check connectivity.

If Chrome reports a used or expired code, press **P** then **Enter** in the interactive Vite terminal and scan the fresh QR. Restart Vite to get a new QR in a non-interactive terminal. A session lasts 30 minutes. Pair again after a reload, a new tab, or a server restart.

To verify the demo failure, select **Corporate email access** and tap **Register incident**. The button stays on **Registering...**. Reload and repeat to confirm the failure.

For fixed mode, stop the server with **Ctrl+C** and run the following command in the same window.

```powershell
pnpm.cmd dev:mobile:fixed --host $demoIp
```

Scan the fresh QR from the terminal and submit the incident again. Check whether ticket **INC-1042** appears.

Mobile development uses port `5173` by default. If that port is busy, stop the process using it or select another port explicitly with `--port`, such as `pnpm.cmd dev:mobile --host $demoIp --port 5180`. Vite exits if the selected port is busy, so the mobile URL always uses the port you selected.

If the page does not open on the phone, try the same address on the PC first. Check that both devices are on the same private network, that the Wi-Fi allows devices to reach each other, and that Windows Firewall allows Node.js on private networks only.

The manual Android validation records the date, device, browser version when available, steps, and observed outcome. It uses fictional data and removes the PC's address from the evidence. [Manual Android report](../../bug.md) · [Android validation](https://github.com/Jesus-engineer/PocketRepro/issues/6)

## Tests

```powershell
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:browser
```

Run the commands from the repository root. The browser test uses installed Chrome and covers fresh, used, and expired QR codes and recovery in the same tab.
