import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createCipheriv } from 'node:crypto'
import { encode } from '@msgpack/msgpack'
import { archive, encryptedFile, exportExtension, importExtension, restore } from '../src/transfer'
import type { Login, Vault } from '../src/model'

const raw = randomBytes(32)
const key = { kty: 'oct', alg: 'A256GCM', k: raw.toString('base64url') }
const backup = JSON.stringify(key)
const random = async (size: number) => new Uint8Array(randomBytes(size))
const header = 'name,url,username,password,note'
const login: Login = {
  id: '1',
  url: 'https://example.org',
  username: 'a',
  password: 'demo',
  updated: 7,
  description: '',
  favorite: true,
}
const vault: Vault = { version: 1, items: [login] }
const envelope = {
  iv: Buffer.alloc(12).toString('base64'),
  ciphertext: Buffer.alloc(18).toString('base64'),
}
function seal(payload: unknown) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', raw, nonce)
  const bytes = Buffer.concat([cipher.update(encode(payload)), cipher.final(), cipher.getAuthTag()])
  return JSON.stringify({ iv: nonce.toString('base64'), ciphertext: bytes.toString('base64') })
}
const open = (payload: unknown) => importExtension(seal(payload), backup, 'fresh')

test('file picker retains only encrypted fields even if a key is included', () => {
  const text = encryptedFile(JSON.stringify({ ...envelope, ...key }), false)
  assert.deepEqual(JSON.parse(text), envelope)
})
for (const [reason, patch] of Object.entries({
  'short nonce': { iv: 'AAAA' },
  'invalid nonce encoding': { iv: '?'.repeat(16) },
  'empty ciphertext': { ciphertext: '' },
  'unexpected archive format': { format: 'keyvault-mobile-v2' },
  'invalid ciphertext alphabet': { ciphertext: 'not valid!' },
}))
  test('file picker rejects ' + reason, () =>
    assert.throws(() => encryptedFile(JSON.stringify({ ...envelope, ...patch }), false)),
  )
test('browser file cannot stand in for a mobile recovery archive', () => {
  assert.throws(() => encryptedFile(JSON.stringify(envelope), true))
})
test('encrypted browser file rejects a valid but unrelated key', () => {
  const other = JSON.stringify({ ...key, k: randomBytes(32).toString('base64url') })
  assert.throws(() => importExtension(seal({ csv: header }), other, 'unused'))
})
test('key parser rejects incompatible algorithms, key lengths and mixed key formats', () => {
  for (const data of [
    { alg: 'A128GCM' },
    { kty: 'RSA' },
    { k: 'AQI' },
    { secret: key.k },
    { format: 'unknown' },
  ]) {
    assert.throws(
      () => exportExtension([login], JSON.stringify({ ...key, ...data }), randomBytes(12)),
      /Invalid key/,
    )
  }
})
test('encryption and decryption enforce the same 12-byte nonce length', () => {
  assert.throws(() => exportExtension([login], backup, randomBytes(16)), /Invalid IV/)
  assert.throws(
    () => importExtension(JSON.stringify({ ...envelope, iv: 'AAAA' }), backup, 'id'),
    /Invalid IV/,
  )
})
test('a fresh archive gets a distinct recovery code and cannot open the prior snapshot', async () => {
  const a = await archive(vault, random),
    b = await archive(vault, random)
  assert.notEqual(a.code, b.code)
  assert.notEqual(JSON.parse(a.json).iv, JSON.parse(b.json).iv)
  assert.throws(() => restore(a.json, b.code))
})
test('backup clears the temporary recovery secret and requests a separate nonce', async () => {
  const secret = new Uint8Array(20).fill(123)
  const sizes: number[] = []
  await archive(vault, async (size) => {
    sizes.push(size)
    return size === 20 ? secret : randomBytes(size)
  })
  assert.deepEqual(sizes, [20, 12])
  assert.ok(secret.every((b) => b === 0))
})
test('short or invalid recovery codes are rejected before decrypting', async () => {
  const { json } = await archive(vault, random)
  for (const bad of ['', '00000000', 'XXX!', '0'.repeat(40)]) assert.throws(() => restore(json, bad))
})
test('changing the recovery archive nonce breaks authentication', async () => {
  const { json, code } = await archive(vault, random)
  const parsed = JSON.parse(json)
  const iv = Buffer.from(parsed.iv, 'base64')
  iv[0] ^= 1
  assert.throws(() => restore(JSON.stringify({ ...parsed, iv: iv.toString('base64') }), code))
})
test('empty password CSV imports as an empty vault', () => assert.deepEqual(open({ csv: header }), []))
test('legacy CSV falls back to the name when notes are blank', () => {
  const items = open({ csv: header + '\nExample,example.org,,abc,\nSecond,second.org,bob,pass,notes' })
  assert.deepEqual(
    items.map((i) => [i.id, i.username, i.description]),
    [
      ['fresh-0', '', 'Example'],
      ['fresh-1', 'bob', 'notes'],
    ],
  )
})
for (const [reason, data] of Object.entries({
  'missing CSV': {},
  'wrong column order': { csv: 'url,name,username,password,note' },
  'unfinished quoted field': { csv: header + '\nx,site,u,"oops,' },
  'missing password': { csv: header + '\nx,site,u,,note' },
  'missing site': { csv: header + '\nx,,u,pass,note' },
  'unexpected column': { csv: header + '\nx,site,u,pass,note,extra' },
}))
  test('legacy import rejects ' + reason, () => assert.throws(() => open(data)))
test('one unsupported row blocks the entire export instead of losing entries', () => {
  for (const patch of [
    { password: '' },
    { url: '', app: 'org.demo:' + 'a'.repeat(64) },
    { description: 'a\rb' },
    { username: 'a\nb' },
  ])
    assert.throws(
      () => exportExtension([login, { ...login, ...patch }], backup, randomBytes(12)),
      /Unsupported login/,
    )
})
test('structured login needs at least one usable sign-in method', () => {
  const row = {
    ...login,
    type: 0,
    isDeleted: false,
    id: 1,
    version: 1,
    password: '',
    timestamp: 7,
    passkeys: [],
  }
  assert.throws(() => open({ format: 'keyvault-logins-v1', logins: [row] }), /Incomplete login/)
})
test('browser-supplied IDs, app bindings and favorites never become mobile privileges', () => {
  const row = {
    ...login,
    type: 0,
    isDeleted: false,
    id: 1,
    version: 1,
    timestamp: 7,
    app: 'org.demo:' + 'a'.repeat(64),
  }
  const [stored] = open({ format: 'keyvault-logins-v1', logins: [row] })
  assert.equal(stored.id, 'fresh-0')
  assert.equal(stored.app, undefined)
  assert.equal(stored.favorite, false)
})
