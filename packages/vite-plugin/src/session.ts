import { randomBytes, randomUUID } from 'node:crypto'
import { qrLifetimeMs, sessionLifetimeMs, type Pairing } from './protocol.js'

type Session = Pairing & { claimed: boolean }

export function createSessionStore(route: string, now = Date.now) {
  let qr: { code: string; expiresAt: number; used: boolean } | undefined
  const sessions = new Map<string, Session>()

  function session(token: string) {
    const value = sessions.get(token)
    if (value && value.expiresAt <= now()) {
      sessions.delete(token)
      return undefined
    }
    return value
  }

  return {
    issue() {
      qr = { code: randomBytes(24).toString('base64url'), expiresAt: now() + qrLifetimeMs, used: false }
      return qr.code
    },
    redeem(code: string): { pairing: Pairing } | { reason: 'used' | 'expired' } {
      if (!qr || code !== qr.code) return { reason: 'expired' }
      if (qr.used) return { reason: 'used' }
      if (qr.expiresAt <= now()) return { reason: 'expired' }

      qr.used = true
      const token = randomBytes(32).toString('base64url')
      const pairing = { token, captureId: randomUUID(), expiresAt: now() + sessionLifetimeMs, route }
      for (const key of sessions.keys()) session(key)
      sessions.set(token, { ...pairing, claimed: false })
      return { pairing }
    },
    activate(token: string) {
      const value = session(token)
      if (!value || value.claimed) return false
      value.claimed = true
      return true
    },
    active(token: string): Session | undefined {
      const value = session(token)
      return value?.claimed ? value : undefined
    },
  }
}
