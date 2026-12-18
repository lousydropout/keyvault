import { decode, encode } from '@msgpack/msgpack'
import { gcm } from '@noble/ciphers/aes.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { base32crockford, base64, base64urlnopad, hex } from '@scure/base'
import { checkMethods, type Methods } from './methods'
import Papa from 'papaparse'
import { parseVault, type Login, type Random, type Vault } from './model'

const utf8 = (value: string) => new TextEncoder().encode(value)
const header = ['name', 'url', 'username', 'password', 'note']
const format = 'keyvault-mobile-v1'

// Never leave a mistakenly selected plaintext key in the file picker state.
export function encryptedFile(json: string, mobile: boolean) {
  const envelope = JSON.parse(json)
  if (
    typeof envelope?.iv !== 'string' ||
    typeof envelope.ciphertext !== 'string' ||
    !/^[A-Za-z0-9+/]{16}$/.test(envelope.iv) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.ciphertext) ||
    (mobile ? envelope.format !== format : 'format' in envelope)
  )
    throw new Error('Choose an encrypted export')
  return JSON.stringify({ iv: envelope.iv, ciphertext: envelope.ciphertext, format: envelope.format })
}

// Mirrors browser-extension/src/sync/vaultKeys.ts. The phone never needs
// signing authority. Verify the backup, derive the AES key and discard it.
function extensionKey(json: string) {
  const backup = JSON.parse(json)
  if (backup.format === 'keyvault-master-v1' && Object.keys(backup).length === 3) {
    const raw = base64.decode(backup.secret)
    const derive = (label: string) => hkdf(sha256, raw, utf8('keyvault/v1'), utf8(label), 32)
    const seed = derive('master/ed25519')
    try {
      if (
        raw.length !== 32 ||
        base64.encode(raw) !== backup.secret ||
        hex.encode(ed25519.getPublicKey(seed)) !== backup.publicKey
      )
        throw new Error('Invalid key')
      return derive('master/aes-256-gcm')
    } finally {
      raw.fill(0)
      seed.fill(0)
    }
  }
  if (
    backup.kty === 'oct' &&
    !('format' in backup || 'secret' in backup || 'publicKey' in backup) &&
    (!backup.alg || backup.alg === 'A256GCM') &&
    typeof backup.k === 'string'
  ) {
    const raw = base64urlnopad.decode(backup.k)
    if (raw.length === 32 && base64urlnopad.encode(raw) === backup.k) return raw
  }
  throw new Error('Invalid key')
}

function unpack(json: string, key: Uint8Array, aad?: Uint8Array) {
  try {
    const data = JSON.parse(json)
    const iv = base64.decode(data.iv)
    if (iv.length !== 12) throw new Error('Invalid IV')
    return gcm(key, iv, aad).decrypt(base64.decode(data.ciphertext))
  } finally {
    key.fill(0)
  }
}

function pack(data: Uint8Array, key: Uint8Array, iv: Uint8Array, aad?: Uint8Array) {
  try {
    if (iv.length !== 12) throw new Error('Invalid IV')
    const ciphertext = gcm(key, iv, aad).encrypt(data)
    return { iv: base64.encode(iv), ciphertext: base64.encode(ciphertext) }
  } finally {
    key.fill(0)
    data.fill(0)
  }
}

const loginFormat = 'keyvault-logins-v1'

function readLogin(value: unknown, id: string): Login {
  const row = value as Methods &
    Pick<Login, 'url' | 'username' | 'password' | 'description'> & {
      type: number
      version: number
      isDeleted: boolean
      timestamp: number
      id: number
    }
  if (
    row?.type !== 0 ||
    row.version !== 1 ||
    row.isDeleted !== false ||
    !Number.isSafeInteger(row.timestamp) ||
    !Number.isSafeInteger(row.id) ||
    !row.url ||
    ![row.url, row.username, row.password, row.description].every((v) => typeof v === 'string')
  )
    throw new Error('Invalid login')
  checkMethods(row)
  const { url, username, password, description, otp, passkeys, linkedSites, formFields } = row
  if (!password && !otp && !passkeys?.length) throw new Error('Incomplete login')
  return {
    id,
    url,
    username,
    password,
    description,
    favorite: false,
    updated: row.timestamp,
    ...(otp && { otp }),
    ...(passkeys && { passkeys }),
    ...(linkedSites && { linkedSites }),
    ...(formFields && { formFields }),
  }
}

export function importExtension(json: string, backup: string, idPrefix: string): Login[] {
  const data = unpack(json, extensionKey(backup))
  try {
    const decoded = decode(data) as { csv?: string; format?: unknown; logins?: unknown }
    // The fallback CSV deliberately excludes passwordless entries and signing material.
    if ('format' in decoded || 'logins' in decoded) {
      if (decoded.format !== loginFormat || !Array.isArray(decoded.logins))
        throw new Error('Invalid login backup')
      return decoded.logins.map((entry, i) => readLogin(entry, idPrefix + '-' + i))
    }
    if (typeof decoded.csv !== 'string') throw new Error('Invalid export')
    const rows = Papa.parse<string[]>(decoded.csv, {
      delimiter: ',',
      newline: '\n',
      skipEmptyLines: true,
    })
    if (rows.errors.length || rows.data.shift()?.join(',') !== header.join(','))
      throw new Error('Invalid CSV')
    return rows.data.map((row, i) => {
      const [name, url, username, password, note] = row
      if (row.length !== 5 || !url || !password) throw new Error('Incomplete login')
      return {
        id: idPrefix + '-' + i,
        url,
        username,
        password,
        description: note || name,
        favorite: false,
        updated: Date.now(),
      }
    })
  } finally {
    data.fill(0)
  }
}

export function exportExtension(items: Login[], backup: string, iv: Uint8Array) {
  // The current extension reader splits lines before handling quoted fields.
  // Refuse lossy transfers instead of corrupting a multiline password.
  const rows = items.map((i) => [i.description, i.url, i.username, i.password, i.description])
  if (
    rows.some(
      (row, index) =>
        (!row[3] && !items[index].otp && !items[index].passkeys?.length) ||
        !row[1] ||
        row.some((value) => /[\r\n]/.test(value)),
    )
  )
    throw new Error('Unsupported login')
  const csv = Papa.unparse([header, ...rows.filter((row) => row[3])], { newline: '\n' })
  if (items.some((i) => i.otp || i.passkeys?.length || i.linkedSites?.length || i.formFields?.length)) {
    const logins = items.map(({ updated, url, username, password, description, otp, passkeys, linkedSites, formFields }, i) => ({
      version: 1,
      id: i + 1,
      type: 0,
      isDeleted: false,
      timestamp: updated,
      url,
      username,
      password,
      description,
      ...(otp && { otp }),
      ...(passkeys && { passkeys }),
      ...(linkedSites && { linkedSites }),
      ...(formFields && { formFields }),
    }))
    return JSON.stringify(pack(encode({ format: loginFormat, logins, csv }), extensionKey(backup), iv))
  }
  return JSON.stringify(pack(encode({ csv }), extensionKey(backup), iv))
}

const label = utf8(format)
function archiveKey(code: string) {
  const bytes = base32crockford.decode(code.replace(/[\s-]/g, '').toUpperCase())
  try {
    if (bytes.length !== 20) throw new Error('Invalid code')
    return hkdf(sha256, bytes, label, utf8('archive'), 32)
  } finally {
    bytes.fill(0)
  }
}

export async function archive(vault: Vault, random: Random) {
  const secret = await random(20)
  const code = base32crockford.encode(secret).match(/.{4}/g)!.join('-')
  secret.fill(0)
  const iv = await random(12)
  const data = pack(utf8(JSON.stringify(vault)), archiveKey(code), iv, label)
  return { code, json: JSON.stringify({ format, ...data }) }
}

export function restore(json: string, code: string) {
  if (JSON.parse(json).format !== format) throw new Error('Invalid archive')
  const data = unpack(json, archiveKey(code), label)
  try {
    return parseVault(new TextDecoder().decode(data))
  } finally {
    data.fill(0)
  }
}
