// The phone can preserve Chrome sign-in material but never signs or advances counters.
// Keep the wire checks compatible with the extension's otp and passkeys modules.
import { base32nopad, base64urlnopad as base64url } from '@scure/base'
import { validFields, mappingKey, type FormField } from '../../shared/formFields'
import { parse } from 'tldts'

const algorithms = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }
const maxCounter = (1n << 64n) - 1n

// Keep counters as decimal strings across JSON, MessagePack and browser storage.
export type Otp = {
  secret: string
  digits: 6 | 7 | 8
  algorithm: keyof typeof algorithms
} & ({ type: 'totp'; period: number } | { type: 'hotp'; counter: string })

function validSecret(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Z2-7]{2,1024}$/.test(value)) return false
  try {
    return base32nopad.encode(base32nopad.decode(value)) === value
  } catch {
    return false
  }
}

export function isOtp(value: unknown): value is Otp {
  const otp = value as Otp
  if (
    !validSecret(otp?.secret) ||
    ![6, 7, 8].includes(otp.digits) ||
    !Object.prototype.hasOwnProperty.call(algorithms, otp.algorithm)
  )
    return false
  if (otp.type === 'totp')
    return Number.isSafeInteger(otp.period) && otp.period > 0 && otp.period <= 86400
  return (
    otp.type === 'hotp' &&
    typeof otp.counter === 'string' &&
    /^(0|[1-9]\d{0,19})$/.test(otp.counter) &&
    BigInt(otp.counter) <= maxCounter
  )
}

export type Passkey = {
  id: string
  rpId: string
  userHandle: string
  username: string
  privateKey: string
  createdAt: number
}

function encoded(value: unknown, min: number, max: number): value is string {
  if (typeof value !== 'string' || value.length > 2 * max) return false
  try {
    const bytes = base64url.decode(value)
    return bytes.length >= min && bytes.length <= max && base64url.encode(bytes) === value
  } catch {
    return false
  }
}

function validDomain(domain: unknown): domain is string {
  if (
    typeof domain !== 'string' ||
    domain.length > 253 ||
    !domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return false
  const parsed = parse(domain, { allowPrivateDomains: true })
  return !parsed.isIp && !!parsed.domain
}

export function isPasskey(value: unknown): value is Passkey {
  const key = value as Passkey
  return (
    encoded(key?.id, 32, 32) &&
    validDomain(key.rpId) &&
    encoded(key.userHandle, 1, 64) &&
    typeof key.username === 'string' &&
    !!key.username &&
    key.username.length <= 256 &&
    encoded(key.privateKey, 64, 512) &&
    Number.isSafeInteger(key.createdAt)
  )
}

export function isPasskeyList(value: unknown): value is Passkey[] {
  return (
    Array.isArray(value) &&
    value.every(isPasskey) &&
    new Set(value.map((k) => k.id)).size === value.length
  )
}

// Keep extension-only links for encrypted transfers. They do not grant
// additional native autofill matches.
export type Methods = { otp?: Otp; passkeys?: Passkey[]; linkedSites?: string[]; formFields?: FormField[] }

export function checkMethods(item: Methods) {
  if ('formFields' in item && !validFields(item.formFields)) throw new Error('Invalid sign-in fields')
  if ('linkedSites' in item) {
    const sites = item.linkedSites
    if (!Array.isArray(sites) || !sites.length || new Set(sites).size !== sites.length ||
        !sites.every((site) => typeof site === 'string' && /^https:\/\/[^\s/?#@]+$/.test(site)))
      throw new Error('Invalid linked sites')
  }
  if (('otp' in item && !isOtp(item.otp)) || ('passkeys' in item && !isPasskeyList(item.passkeys)))
    throw new Error('Invalid sign-in method')
}

export function methodsLabel(item: Methods) {
  return [item.otp?.type.toUpperCase(), item.passkeys?.length ? 'Passkey' : '']
    .filter(Boolean)
    .join(' · ')
}

// Property and passkey order can change between JSON and MessagePack writers.
export function sameMethods(left: Methods, right: Methods) {
  if (JSON.stringify(mappingKey(left.formFields)) !== JSON.stringify(mappingKey(right.formFields))) return false
  const sites = new Set(left.linkedSites)
  if (sites.size !== (right.linkedSites?.length ?? 0) || right.linkedSites?.some((site) => !sites.has(site)))
    return false
  const a = left.otp,
    b = right.otp
  if (
    a?.type !== b?.type ||
    a?.algorithm !== b?.algorithm ||
    a?.digits !== b?.digits ||
    a?.secret !== b?.secret ||
    (a?.type === 'hotp' && b?.type === 'hotp' && a.counter !== b.counter) ||
    (a?.type === 'totp' && b?.type === 'totp' && a.period !== b.period)
  )
    return false
  const l = left.passkeys ?? [],
    r = right.passkeys ?? []
  if (l.length !== r.length) return false
  if (!l.length) return true
  const byId = new Map(r.map((k) => [k.id, k]))
  return l.every((k) => {
    const other = byId.get(k.id)
    return (
      !!other &&
      k.privateKey === other.privateKey &&
      k.username === other.username &&
      k.userHandle === other.userHandle &&
      k.rpId === other.rpId &&
      k.createdAt === other.createdAt
    )
  })
}
