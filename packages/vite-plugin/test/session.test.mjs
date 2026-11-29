import assert from 'node:assert/strict'
import test from 'node:test'
import { qrLifetimeMs, sessionLifetimeMs } from '../dist/protocol.js'
import { createSessionStore } from '../dist/session.js'

test('redeems a new code and activates its session once', () => {
  const store = createSessionStore('/incidents', () => 0)
  const code = store.issue()
  const { pairing } = store.redeem(code)

  assert.equal(pairing.route, '/incidents')
  assert.deepEqual(store.redeem(code), { reason: 'used' })
  assert.equal(store.activate(pairing.token), true)
  assert.equal(store.activate(pairing.token), false)
})

test('expires unclaimed codes and sessions at their respective deadlines', () => {
  let now = 0
  const store = createSessionStore('/incidents', () => now)
  const { pairing } = store.redeem(store.issue())
  const code = store.issue()

  now = qrLifetimeMs
  assert.deepEqual(store.redeem(code), { reason: 'expired' })
  assert.ok(store.redeem(store.issue()).pairing)
  now = sessionLifetimeMs
  assert.equal(store.activate(pairing.token), false)
})
