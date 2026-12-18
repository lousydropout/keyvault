// Run with Bun so both ends of the transfer use the real extension codecs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import {
  exportCryptoKey,
  generateKey,
  importCryptoKey,
} from '../../../browser-extension/src/utils/encryption'
import { encryptLoginBackup, decryptAndParseCSV } from '../../../browser-extension/src/utils/csv'
import { basePasswordCred } from '../../../browser-extension/src/utils/credentials'

// Exercise the key format supported by the checked-out extension. Older
// releases export a JWK directly, before the master backup module existed.
const vaultKeys = new URL('../../../browser-extension/src/sync/vaultKeys.ts', import.meta.url)
const { createVaultBackup, openVaultKeys } = (await Bun.file(vaultKeys).exists())
  ? await import(vaultKeys.href)
  : {
      createVaultBackup: async () => exportCryptoKey(await generateKey()),
      openVaultKeys: async (jwk) => ({ key: await importCryptoKey(jwk) }),
    }

const [, , mode, directory] = process.argv
const file = (name) => join(directory, name + '.json')
const current = {
  ...basePasswordCred,
  id: 1,
  otp: {
    type: 'hotp',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA1',
    digits: 6,
    counter: '9007199254740993',
  },
  timestamp: 200,
  url: 'https://transfer.example',
  username: 'alex',
  password: 'Synthetic, "quote" 🔑',
  description: 'Test, account',
}
if (mode === 'prepare') {
  const backup = await createVaultBackup()
  const { key } = await openVaultKeys(backup)
  const json = await encryptLoginBackup(key, [
    { ...current, timestamp: 100, password: 'obsolete' },
    current,
    { ...current, id: 2, username: 'deleted' },
    { ...basePasswordCred, url: current.url, id: 2, timestamp: 300, isDeleted: true },
  ])
  await Bun.write(file('credentials'), JSON.stringify(json))
  await Bun.write(file('key'), JSON.stringify(backup))
  await Bun.write(file('wrong'), JSON.stringify(await createVaultBackup()))
} else {
  assert.equal(mode, 'verify')
  const { key } = await openVaultKeys(await Bun.file(file('key')).json())
  const exported = await Bun.file(file('returned')).text()
  assert.ok(!exported.includes(current.url) && !exported.includes(current.username))
  const result = await decryptAndParseCSV(key, exported)
  assert.ok(result.success)
  assert.equal(result.credentials.length, 1)
  const [record] = result.credentials
  assert.deepEqual(record.otp, current.otp)
  assert.equal(record.url, current.url)
  assert.equal(record.username, current.username)
  assert.equal(record.description, 'Edited on Android')
  assert.ok(record.password === current.password, 'Exported password changed in transit')
  console.log('PASS Extension decrypted the edited Android export with the original password intact')
}
