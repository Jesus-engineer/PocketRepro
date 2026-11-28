import { namespace, recovery, storageKey, type Pairing } from './protocol.js'

const status = document.querySelector('[role="status"]')!
let request: AbortController | undefined

function readPairingLink() {
  const code = location.hash.slice(1)
  history.replaceState(null, '', location.pathname)
  request?.abort()
  if (!code) {
    status.textContent = 'A pairing code is missing. ' + recovery
    return
  }
  request = new AbortController()
  status.textContent = 'Connecting to the PC…'
  void pair(code, request.signal)
}

async function pair(code: string, signal: AbortSignal) {
  try {
    const response = await fetch(namespace + '/session', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal,
    })
    if (!response.ok) {
      const { message } = await response.json()
      if (!signal.aborted) status.textContent = message
      return
    }

    const pairing: Pairing = await response.json()
    if (signal.aborted) return
    sessionStorage.setItem(storageKey, JSON.stringify(pairing))
    location.replace(pairing.route)
  } catch {
    if (!signal.aborted) {
      status.textContent = 'Could not connect. Check that both devices are on the same network. ' + recovery
    }
  }
}

window.addEventListener('hashchange', readPairingLink)
readPairingLink()
