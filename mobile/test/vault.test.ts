import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, webcrypto } from 'node:crypto'
import { encode, decode } from '@msgpack/msgpack'
import {
  alphabets,
  defaultOptions,
  generate,
  merge,
  normalizeSite,
  parseVault,
  type Login,
  type Vault,
} from '../src/model'
import { archive, encryptedFile, restore, importExtension, exportExtension } from '../src/transfer'

const random = async (size: number) => new Uint8Array(randomBytes(size))
const login: Login = {
  id: 'one',
  url: 'https://example.org',
  username: 'alex',
  password: 'comma, "quote" 🍋',
  favorite: true,
  description: 'site, note',
  updated: 1,
}
const vault: Vault = { version: 1, items: [login] }

test('normalizes a site without trusting deceptive URLs or other origins', () => {
  assert.equal(normalizeSite('Example.org'), login.url)
  assert.equal(normalizeSite('HTTPS://EXAMPLE.ORG:443/signin'), login.url)
  for (const url of [
    'https://example.org@evil.org',
    'http://example.org',
    'example.org:444',
    'javascript:bad',
    'foo..bar',
    'a\\.b',
  ]) {
    assert.throws(() => normalizeSite(url))
  }
})

test('malformed records, ambiguous IDs and future schemas fail closed', () => {
  for (const data of [
    { version: 2, items: [] },
    { version: 1, items: [login, login] },
    ...[{ app: 'unverified' }, { username: null }, { id: '' }, { password: 3 }].map((changes) => ({
      version: 1,
      items: [{ ...login, ...changes }],
    })),
  ]) {
    assert.throws(() => parseVault(JSON.stringify(data)))
  }
})

test('existing credentials survive a competing import and duplicates are skipped', () => {
  const fresh = { ...login, username: 'other', id: 'two' }
  const incoming = [
    fresh,
    { ...login, id: 'three', password: 'do not overwrite' },
    fresh,
    { ...login, username: 'different' },
  ]
  assert.deepEqual(merge([login], incoming), {
    merged: [login, fresh],
    duplicates: 1,
    conflicts: 2,
    added: 1,
  })
  assert.equal(login.username, 'alex')
})

test('generation uses the selected classes and requested length', async () => {
  for (const length of [12, 24, 64]) {
    const pw = await generate(length, defaultOptions, random)
    assert.equal(pw.length, length)
    for (const group of Object.values(alphabets)) assert.ok([...pw].some((c) => group.includes(c)))
  }
  const digits = { Lowercase: false, Uppercase: false, Symbols: false, Numbers: true }
  assert.match(await generate(16, digits, random), /^\d{16}$/)
  await assert.rejects(generate(12, { ...digits, Numbers: false }, random))
  await assert.rejects(generate(24, defaultOptions, async () => new Uint8Array(256)))
})

test('encrypted backup round trip, wrong code and tampering', async () => {
  const { code, json } = await archive(vault, random)
  assert.ok(!json.includes(login.username) && !json.includes(login.url) && !json.includes(code))
  assert.deepEqual(restore(json, code.toLowerCase().replace(/-/g, ' ')), vault)
  assert.throws(() => restore(json, (code[0] === 'A' ? 'B' : 'A') + code.slice(1)))
  assert.throws(() => restore(json.replace('mobile-v1', 'mobile-v2'), code))
  const damaged = JSON.parse(json)
  damaged.ciphertext = damaged.ciphertext.slice(4)
  assert.throws(() => restore(JSON.stringify(damaged), code))
})

// Same synthetic inputs as browser-extension/src/sync/vaultKeys.test.ts.
// Use WebCrypto independently of mobile's Hermes-compatible implementation.
const master = {
  format: 'keyvault-master-v1',
  secret: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  publicKey: 'e1c2129c75ebeb903ee2c9d5a65748d78cdd18a8f9fb188341efccfae260ae75',
}
const legacy = {
  kty: 'oct',
  k: master.secret.slice(0, -1),
  alg: 'A256GCM',
  ext: true,
  key_ops: ['encrypt', 'decrypt'],
}
const { subtle } = webcrypto

test('file selection rejects key files and distinguishes recovery archives', async () => {
  const { json, code } = await archive(vault, random)
  for (const key of [legacy, master]) assert.throws(() => encryptedFile(JSON.stringify(key), false))
  assert.throws(() => encryptedFile(json, false))
  assert.deepEqual(restore(encryptedFile(json, true), code), vault)
})

for (const [kind, backup] of Object.entries({ legacy, master })) {
  test(kind + ' encrypted JSON transfers match the extension in both directions', async () => {
    const bytes = Buffer.from(master.secret, 'base64')
    const raw =
      kind === 'legacy'
        ? bytes
        : await subtle.deriveBits(
            {
              name: 'HKDF',
              salt: Buffer.from('keyvault/v1'),
              info: Buffer.from('master/aes-256-gcm'),
              hash: 'SHA-256',
            },
            await subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits']),
            256,
          )
    const key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    const iv = randomBytes(12)
    const csv =
      'name,url,username,password,note\nname,https://example.org,alex,"comma, ""quote"" 🍋","note\n2"'
    const cipher = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new Uint8Array(encode({ csv })))
    const json = JSON.stringify({
      iv: iv.toString('base64'),
      ciphertext: Buffer.from(cipher).toString('base64'),
    })
    const imported = importExtension(json, JSON.stringify(backup), 'prefix')
    assert.equal(imported[0].password, login.password)
    assert.equal(imported[0].description, 'note\n2')
    assert.throws(() => importExtension(json, JSON.stringify({ ...master, publicKey: 'bad' }), 'x'))
    assert.throws(() => importExtension(json, JSON.stringify({ ...legacy, ...master }), 'x'))
    const encoded = JSON.parse(exportExtension([login], JSON.stringify(backup), await random(12)))
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(encoded.iv, 'base64') },
      key,
      Buffer.from(encoded.ciphertext, 'base64'),
    )
    assert.deepEqual(decode(new Uint8Array(plain)), {
      csv: 'name,url,username,password,note\n"site, note",https://example.org,alex,"comma, ""quote"" 🍋","site, note"',
    })
    assert.throws(() => exportExtension(imported, JSON.stringify(backup), iv))
  })
}
