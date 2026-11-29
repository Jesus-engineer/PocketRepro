import { namespace, pairedTabKey, recovery, sessionLifetimeMs, storageKey, type Pairing } from './protocol.js'
import { showPairingIndicator, showSessionMessage } from './panel.js'

async function connect() {
  const script = document.querySelector<HTMLScriptElement>('script[data-pocketrepro]')
  if (!script?.dataset.pocketrepro) return
  const options: { route: string } = JSON.parse(decodeURIComponent(script.dataset.pocketrepro))
  if (location.pathname !== options.route) return

  let pending: string | null
  try {
    pending = sessionStorage.getItem(storageKey)
    if (!pending) {
      if (sessionStorage.getItem(pairedTabKey)) showSessionMessage('Pair again to start a new session. ' + recovery)
      return
    }
    sessionStorage.removeItem(storageKey)
    sessionStorage.setItem(pairedTabKey, 'true')
  } catch {
    return
  }

  try {
    const pairing: Pairing = JSON.parse(pending)
    const response = await fetch(namespace + '/activate', {
      method: 'POST',
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + pairing.token },
    })
    if (!response.ok) {
      showSessionMessage('Your pairing session is unavailable. ' + recovery)
      return
    }
    const clearIndicator = showPairingIndicator()
    window.setTimeout(() => {
      clearIndicator()
      showSessionMessage('Your pairing session has expired. ' + recovery)
    }, sessionLifetimeMs)
  } catch {
    showSessionMessage('Could not start your PocketRepro session. ' + recovery)
  }
}

void connect()
