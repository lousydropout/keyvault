// Run with Bun from browser-extension to use its TypeScript path aliases.
import assert from 'node:assert/strict'
import { importExtension, exportExtension } from '../../src/transfer'
import { createVaultBackup, openVaultKeys } from '../../../browser-extension/src/sync/vaultKeys'
import { encryptLoginBackup, decryptAndParseCSV } from '../../../browser-extension/src/utils/csv'
import { createNewPasswordCred } from '../../../browser-extension/src/utils/credentials'
import { parseOtp } from '../../../browser-extension/src/utils/otp'
import { parsePasskeyRequest, createPasskey } from '../../../browser-extension/src/utils/passkeys'

const backup = await createVaultBackup()
const { key } = await openVaultKeys(backup)
const url = 'https://login.example.org'
const { passkey } = await createPasskey(
  parsePasskeyRequest(
    {
      kind: 'create',
      rpId: 'example.org',
      ids: [],
      challenge: Buffer.alloc(32, 1).toString('base64url'),
      es256: true,
      userHandle: 'AQI',
      username: 'alice',
      credProps: true,
    },
    url,
  ),
  true,
)
const base = { url, username: 'alice', password: '', description: 'test' }
const seed = 'JBSWY3DPEHPK3PXP'
const entries = [
  { ...base, username: 'iam', password: 'example', formFields: [
    { role: 'text', label: 'Account', value: 'tenant', target: { id: 'account' }, fill: true },
  ] },
  { ...base, username: 'linked', password: 'example', linkedSites: ['https://second.example.org:8443'] },
  { ...base, passkeys: [passkey] },
  { ...base, username: 'otp', otp: parseOtp(seed, 'hotp', '9007199254740993') },
  { ...base, username: 'both', password: 'a, "quote" 🔑', otp: parseOtp(seed) },
]
for (const group of [...entries.map((e) => [e]), entries]) {
  const encrypted = await encryptLoginBackup(
    key,
    group.map((e) => createNewPasswordCred(e)),
  )
  const imported = importExtension(JSON.stringify(encrypted), JSON.stringify(backup), 'new')
  const payload = exportExtension(
    imported,
    JSON.stringify(backup),
    crypto.getRandomValues(new Uint8Array(12)),
  )
  const restored = await decryptAndParseCSV(key, payload)
  assert.ok(restored.success)
  assert.equal(restored.credentials.length, group.length)
  for (const expected of group) {
    const actual = restored.credentials.find((entry) => entry.username === expected.username)
    for (const field of Object.keys(expected)) assert.deepEqual(actual[field], expected[field])
  }
}
console.log('Chrome → mobile → Chrome encrypted login transfers passed')
