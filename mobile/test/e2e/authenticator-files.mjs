// From mobile, set KEYVAULT_DIST to the extracted extension and run
// node --import tsx test/e2e/authenticator-files.mjs. The mobile side uses the file codecs and merge function.
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { createVaultBackup } from '../../../browser-extension/src/sync/vaultKeys.ts'
import { createPasskey, parsePasskeyRequest } from '../../../browser-extension/src/utils/passkeys.ts'
import { extensionProfile } from '../../../frontend/test/e2e/extension-profile.mjs'
import { expandLogin } from '../../../frontend/test/e2e/login-card.mjs'
import { relyingParty, verifyAccount } from '../../../frontend/test/e2e/passkey-rp.mjs'
import transfer from '../../src/transfer.ts'
import model from '../../src/model.ts'

const origin = 'https://login.example.test'
const username = 'alice'
const registrations = []
for (let i = 0; i < 2; i++) {
  const request = parsePasskeyRequest(
    {
      kind: 'create',
      rpId: 'example.test',
      ids: [],
      challenge: randomBytes(32).toString('base64url'),
      es256: true,
      userHandle: Buffer.from(username).toString('base64url'),
      username,
    },
    origin,
  )
  registrations.push(await createPasskey(request))
}
const passkeys = registrations.map(({ passkey }) => passkey)
const hotp = {
  type: 'hotp',
  algorithm: 'SHA256',
  digits: 8,
  counter: '9007199254740993',
  secret: 'JBSWY3DPEHPK3PXP',
}
const totp = {
  type: 'totp',
  algorithm: 'SHA512',
  digits: 7,
  period: 45,
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
}
const base = { type: 0, version: 1, isDeleted: false, timestamp: 1234, password: '', description: '' }
const rows = [
  { ...base, id: 1, url: origin, username, otp: hotp, passkeys },
  { ...base, id: 2, url: 'https://clock.test', username: 'bob', otp: totp },
]

function checkMethods(items, counter) {
  assert.equal(items.length, 2)
  const account = items.find((item) => item.url === origin && item.username === username)
  const clock = items.find((item) => item.url === rows[1].url && item.username === rows[1].username)
  assert(isDeepStrictEqual(account?.passkeys, passkeys), 'Passkey identity or key material changed')
  assert(isDeepStrictEqual(account.otp, { ...hotp, counter }), 'Unexpected HOTP settings')
  assert(isDeepStrictEqual(clock?.otp, totp) && !clock.passkeys, 'Unexpected TOTP login methods')
}

function issuerCode(algorithm, key, counter, digits) {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac(algorithm, key).update(bytes).digest()
  const value = digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff
  return String(value % 10 ** digits).padStart(digits, '0')
}

async function exportFromProfile(backup, file) {
  const recovering = file !== undefined
  const { ctx, extensionId } = await extensionProfile('', 20000)
  try {
    const panel = ctx.pages()[0]
    const click = (name) => panel.getByRole('button', { name, exact: true }).click()
    const url = 'chrome-extension://' + extensionId
    await panel.goto(url + '/manifest.json')
    await panel.evaluate((state) => chrome.storage.local.set(state), {
      step: '3',
      jwk: backup,
      passkeyPopup: 'false',
      ...(!recovering && { pendingCreds: JSON.stringify(rows) }),
    })
    await panel.goto(url + '/side_panel/index.html')
    await click('No passphrase')
    await panel.getByRole('checkbox').check()
    await click('Continue without passphrase')
    await click('Settings')
    await click('Import and export')

    if (recovering) {
      await panel.getByLabel('Select encrypted JSON').setInputFiles({
        name: 'logins.json',
        mimeType: 'application/json',
        buffer: Buffer.from(file),
      })
      await panel.getByText('Imported 2. Skipped 0 duplicates.').waitFor()
      await click('Vault')
      await expandLogin(panel, 'clock.test')
      const time = Date.now() + 1000
      await panel.clock.setFixedTime(new Date(time))
      await panel.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      const expected = issuerCode('sha512', '12345678901234567890', Math.floor(time / 45000), 7)
      await panel.getByText(expected, { exact: true }).waitFor()
      await expandLogin(panel, 'login.example.test')
      await click('Generate code')
      const issued = issuerCode('sha256', Buffer.from('48656c6c6f21deadbeef', 'hex'), hotp.counter, 8)
      await panel.getByText(issued, { exact: true }).waitFor()

      const site = await ctx.newPage()
      await site.route('**/*', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Test RP</title>' }),
      )
      await site.goto(origin)
      await site.bringToFront()
      await site.waitForFunction(() => Object.hasOwn(navigator.credentials, 'get'))
      const { request, result } = relyingParty(site)
      for (const { response } of registrations) {
        await request('get', response.id, 'example.test', 'preferred')
        await click('Sign in')
        verifyAccount({ id: response.id, response }, await result(), origin, username)
      }
      await panel.bringToFront()
      await click('Settings')
      await click('Import and export')
    }

    const download = panel.waitForEvent('download')
    await click('Export encrypted JSON')
    return await readFile(await (await download).path(), 'utf8')
  } finally {
    await ctx.close()
  }
}

const legacy = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
  'encrypt',
  'decrypt',
])
for (const key of [await createVaultBackup(), await crypto.subtle.exportKey('jwk', legacy)]) {
  const backup = JSON.stringify(key)
  const originalFile = await exportFromProfile(backup)
  const items = transfer.importExtension(originalFile, backup, 'original')
  checkMethods(items, hotp.counter)
  const { json, code } = await transfer.archive({ version: 1, items }, async (size) => randomBytes(size))
  const recovered = transfer.restore(json, code)
  checkMethods(recovered.items, hotp.counter)
  const file = transfer.exportExtension(recovered.items, backup, randomBytes(12))
  assert(file.length > 0, 'Expected an encrypted mobile export')
  const advancedFile = await exportFromProfile(backup, file)
  const newer = transfer.importExtension(advancedFile, backup, 'advanced')
  checkMethods(newer, '9007199254740994')

  // A stale mobile import must flag the changed counter and leave the newer copy intact.
  const { conflicts, duplicates, merged } = model.merge(newer, items)
  assert.equal(conflicts, 1)
  assert.equal(duplicates, 1)
  checkMethods(merged, '9007199254740994')
  console.log(
    'PASS',
    key.format ?? 'legacy JWK',
    'mobile recovery, both assertions, TOTP, HOTP and stale import',
  )
}
