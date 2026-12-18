import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appName,
  defaultOptions,
  generate,
  merge,
  normalizeSite,
  parseVault,
  site,
  type Login,
} from '../src/model'

const app = 'org.example.demo:' + 'a'.repeat(64)
const login: Login = {
  id: 'primary',
  url: 'https://shop.example.org',
  username: 'ada',
  password: 'fixture',
  description: '',
  favorite: false,
  updated: 42,
}
const read = (changes: Record<string, unknown>) =>
  parseVault(JSON.stringify({ version: 1, items: [{ ...login, ...changes }] }))

test('app-only entries keep the signing identity but display just the app name', () => {
  const [item] = read({ app, url: '' }).items
  assert.equal(item.app, app)
  assert.equal(appName(item), 'org.example.demo')
  assert.equal(site(item), 'org.example.demo')
  assert.equal(normalizeSite('  '), '')
})
test('linked web login displays the host without query, path or fragment', () => {
  for (const tail of ['?v=1', '#fragment', '/path?secret']) {
    const item = { ...login, app, url: login.url + tail }
    assert.equal(site(item), 'shop.example.org')
  }
  assert.equal(appName(login), '')
})
test('empty vault is valid but non-array items are rejected', () => {
  assert.deepEqual(parseVault('{"version":1,"items":[]}').items, [])
  assert.throws(() => parseVault('{"version":1,"items":{}}'))
})
for (const [name, changes] of Object.entries({
  'no website or app': { url: '' },
  'non-boolean favorite': { favorite: 1 },
  'fractional timestamp': { updated: 1.1 },
  'unsafe timestamp': { updated: 2 ** 53 },
  'truncated app signature': { app: app.slice(0, -1) },
  'extra app signature': { app: app + ':bad' },
  'invalid authenticator': { otp: {} },
  'null passkey list': { passkeys: null },
}))
  test('vault rejects ' + name, () => assert.throws(() => read(changes)))

test('normalization accepts maximum-length labels and domains', () => {
  const label = 'x'.repeat(63)
  const host = [label, label, label, 'y'.repeat(61)].join('.')
  assert.equal(normalizeSite(host), 'https://' + host)
  assert.throws(() => normalizeSite(host + 'z'))
  assert.throws(() => normalizeSite(label + 'z.org'))
})
test('invalid label boundaries and encoded host separators are never normalized', () => {
  for (const host of [
    '-bad.org',
    'bad-.org',
    'bad.org.',
    'bad%2eorg',
    'a b.org',
    'https://a.org:443@evil.org',
  ])
    assert.throws(() => normalizeSite(host), host)
})
test('two applications with the same package but different signers remain separate', () => {
  const native = { ...login, url: '', app }
  const changed = { ...native, id: 'new', app: app.replace(/a+$/, 'b'.repeat(64)) }
  assert.deepEqual(merge([native], [changed]).merged, [native, changed])
})
test('matching app and user conflict even when the linked website changed', () => {
  const original = { ...login, app }
  const result = merge([original], [{ ...original, url: '', id: 'second' }])
  assert.equal(result.conflicts, 1)
  assert.deepEqual(result.merged, [original])
})
test('same site with distinct accounts and same account on subdomains stay distinct', () => {
  const second = { ...login, id: 'second', username: 'bob' }
  const third = { ...login, id: 'third', url: 'https://example.org' }
  assert.equal(merge([login], [second, third]).added, 2)
})
test('repeat imports retain local favorites and timestamps without mutating inputs', () => {
  const original = Object.freeze({ ...login, favorite: true })
  const items = [original]
  const incoming = { ...login, id: 'new', updated: 999 }
  const result = merge(items, [incoming])
  assert.equal(result.duplicates, 1)
  assert.notEqual(result.merged, items)
  assert.deepEqual(result.merged, [original])
  assert.equal(incoming.favorite, false)
})
test('same authenticator serialized in a different property order is a duplicate', () => {
  const otp = {
    type: 'totp',
    algorithm: 'SHA1',
    digits: 6,
    secret: 'JBSWY3DPEHPK3PXP',
    period: 30,
  } as const
  const { period, ...rest } = otp
  assert.equal(merge([{ ...login, otp }], [{ ...login, otp: { period, ...rest } }]).duplicates, 1)
})
const digits = { Lowercase: false, Uppercase: false, Numbers: true, Symbols: false }
test('generator validates options before requesting entropy', async () => {
  let requests = 0
  const source = async () => {
    requests++
    return new Uint8Array(256)
  }
  for (const length of [11, 65, NaN, 12.5, Infinity])
    await assert.rejects(generate(length, digits, source), /Invalid options/)
  await assert.rejects(generate(12, { ...digits, Numbers: false }, source), /Invalid options/)
  assert.equal(requests, 0)
})
test('generator discards biased tail bytes and clears the entropy buffer on success', async () => {
  const bytes = new Uint8Array([250, 251, 252, 253, 254, 255, 249, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.equal(await generate(12, digits, async () => bytes), '901234567890')
  assert.ok(bytes.every((x) => x === 0))
})
test('incomplete candidate can span multiple entropy reads', async () => {
  const batches = [new Uint8Array(7).fill(1), new Uint8Array(5).fill(2)]
  assert.equal(await generate(12, digits, async () => batches.shift()!), '111111122222')
})
test('generator discards complete candidates missing a required group', async () => {
  const bytes = new Uint8Array([...Array(12).fill(0), ...Array(11).fill(1), 26])
  assert.equal(await generate(12, { ...digits, Lowercase: true }, async () => bytes), 'bbbbbbbbbbb0')
})
test('generator bounds repeated failures and erases rejected buffers', async () => {
  const batches: Uint8Array[] = []
  await assert.rejects(
    generate(12, defaultOptions, async (size) => {
      const bytes = new Uint8Array(size).fill(1)
      batches.push(bytes)
      return bytes
    }),
    /Generation failed/,
  )
  assert.equal(batches.length, 32)
  assert.ok(batches.every((bytes) => bytes.every((x) => x === 0)))
})
test('generator propagates entropy failures without a fallback', async () => {
  await assert.rejects(
    generate(12, digits, async () => {
      throw new Error('device failed')
    }),
    /device failed/,
  )
})
