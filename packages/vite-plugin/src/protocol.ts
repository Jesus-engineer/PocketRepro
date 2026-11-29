export const namespace = '/__pocketrepro'
export const pairPath = `${namespace}/pair`
export const storageKey = 'pocketrepro.pending-session'
export const pairedTabKey = 'pocketrepro.paired-tab'
export const qrLifetimeMs = 120_000
export const sessionLifetimeMs = 30 * 60_000

export const recovery = 'Ask the PC operator to press P then Enter in the Vite terminal, then scan the new QR code.'

export type Pairing = { token: string; expiresAt: number; route: string }
