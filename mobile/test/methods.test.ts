import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOtp, isPasskeyList, isPasskey, methodsLabel, sameMethods } from '../src/methods'

const otp = {
  type: 'totp',
  algorithm: 'SHA256',
  digits: 8,
  period: 60,
  secret: 'JBSWY3DPEHPK3PXP',
} as const
const key = {
  id: Buffer.alloc(32, 1).toString('base64url'),
  privateKey: Buffer.alloc(128, 2).toString('base64url'),
  userHandle: 'AQ',
  username: 'user',
  createdAt: 32,
  rpId: 'login.example.org',
}
const other = { ...key, id: Buffer.alloc(32, 3).toString('base64url') }
test('accepts the browser OTP algorithms and digit counts', () => {
  for (const algorithm of ['SHA1', 'SHA256', 'SHA512'])
    for (const digits of [6, 7, 8]) assert.ok(isOtp({ ...otp, algorithm, digits }))
})
test('TOTP accepts only whole periods from one second through one day', () => {
  for (const period of [1, 30, 86400]) assert.ok(isOtp({ ...otp, period }))
  for (const period of [0, -1, 86401, 1.5, '30']) assert.equal(isOtp({ ...otp, period }), false)
})
test('HOTP counters retain unsigned 64-bit precision and reject noncanonical forms', () => {
  const valid = (counter: unknown) => isOtp({ ...otp, type: 'hotp', counter })
  for (const value of ['0', '1', '18446744073709551615']) assert.ok(valid(value))
  for (const value of ['-1', '00', '01', '1.1', '1e6', 1, '18446744073709551616', ' 1'])
    assert.equal(valid(value), false)
})
for (const [reason, patch] of Object.entries({
  'unsupported algorithm': { algorithm: 'MD5' },
  'inherited algorithm': { algorithm: 'constructor' },
  'non-standard digit count': { digits: 9 },
  'unknown type': { type: 'steam' },
  'invalid base32': { secret: 'A!' },
  'invalid leftover bits': { secret: 'AB' },
  'oversize secret': { secret: 'A'.repeat(1025) },
}))
  test('OTP rejects ' + reason, () => assert.equal(isOtp({ ...otp, ...patch }), false))

test('valid passkeys include distinct keys for the same user', () => {
  assert.ok(isPasskeyList([key, other]))
  assert.equal(isPasskeyList([key, key]), false)
})
test('relying party must be a domain below a public or private suffix', () => {
  for (const rpId of [
    'com',
    'co.uk',
    'github.io',
    'localhost',
    '127.0.0.1',
    '-invalid.org',
    'bad..org',
    'example.org/path',
  ])
    assert.equal(isPasskey({ ...key, rpId }), false, rpId)
  assert.ok(isPasskey({ ...key, rpId: 'demo.github.io' }))
})
for (const [reason, patch] of Object.entries({
  'malformed ID': { id: '!@#$' },
  'truncated ID': { id: key.id.slice(0, 40) },
  'padded ID': { id: key.id + '=' },
  'empty handle': { userHandle: '' },
  'oversize handle': { userHandle: Buffer.alloc(65).toString('base64url') },
  'missing username': { username: '' },
  'oversize username': { username: 'x'.repeat(257) },
  'truncated private key': { privateKey: 'AQ' },
  'invalid creation time': { createdAt: 1.5 },
}))
  test('passkey rejects ' + reason, () => assert.equal(isPasskey({ ...key, ...patch }), false))

test('method summaries reveal no seeds or key material', () => {
  assert.equal(methodsLabel({}), '')
  assert.equal(methodsLabel({ otp, passkeys: [key, other] }), 'TOTP · Passkey')
})
test('reordering passkeys is harmless, replacing key material is a conflict', () => {
  assert.ok(sameMethods({ passkeys: [key, other] }, { passkeys: [other, key] }))
  assert.equal(sameMethods({ passkeys: [key] }, { passkeys: [other] }), false)
  assert.equal(
    sameMethods({ passkeys: [key] }, { passkeys: [{ ...key, privateKey: 'different' }] }),
    false,
  )
})
test('TOTP changes to a period or seed count as a conflict', () => {
  for (const patch of [{ period: 30 }, { secret: 'MY' }])
    assert.equal(sameMethods({ otp }, { otp: { ...otp, ...patch } }), false)
})
