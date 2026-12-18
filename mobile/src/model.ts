import { checkMethods, type Methods } from './methods'

export interface Login extends Methods {
  id: string
  url: string
  username: string
  password: string
  description: string
  favorite: boolean
  updated: number
  app?: string
}

export type Vault = { version: 1; items: Login[] }

export const appName = (item: Login) => item.app?.split(':')[0] ?? ''
export const site = (item: Login) =>
  item.url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || appName(item)

export function parseVault(json: string): Vault {
  const data = JSON.parse(json)
  const seen = new Set<string>()
  if (data?.version !== 1 || !Array.isArray(data.items)) throw new Error('Invalid vault')
  for (const item of data.items) {
    if (
      !item ||
      !['url', 'id', 'username', 'password', 'description'].every((k) => typeof item[k] === 'string') ||
      !item.id ||
      seen.has(item.id) ||
      typeof item.favorite !== 'boolean' ||
      !Number.isSafeInteger(item.updated) ||
      (!item.url && !item.app) ||
      (item.app !== undefined &&
        (typeof item.app !== 'string' || !/^[a-zA-Z0-9_.]+:[a-f0-9]{64}$/.test(item.app)))
    )
      throw new Error('Invalid login')
    checkMethods(item)
    seen.add(item.id)
  }
  return data
}

export function normalizeSite(input: string) {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const address = trimmed.match(/^(?:https:\/\/)?([^\s/?#@:]+)(?::443)?(?:[/?#][^\s\\]*)?$/i)
  if (
    !address ||
    address[1].length > 253 ||
    !address[1].split('.').every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s))
  )
    throw new Error('Enter a domain like example.com or an HTTPS address.')
  return 'https://' + address[1].toLowerCase()
}

export function merge(items: Login[], incoming: Login[]) {
  const merged = [...items]
  let duplicates = 0,
    conflicts = 0
  for (const row of incoming) {
    const previous = merged.find(
      (i) =>
        i.id === row.id ||
        (i.username === row.username && ((i.url && i.url === row.url) || (i.app && i.app === row.app))),
    )
    if (!previous) merged.push(row)
    else if (
      previous.password === row.password &&
      previous.username === row.username &&
      previous.url === row.url &&
      previous.app === row.app &&
      previous.description === row.description &&
      JSON.stringify(previous.otp) === JSON.stringify(row.otp) &&
      JSON.stringify(previous.passkeys) === JSON.stringify(row.passkeys)
    )
      duplicates++
    else conflicts++
  }
  return { merged, duplicates, conflicts, added: merged.length - items.length }
}

export const alphabets = {
  Lowercase: 'abcdefghijklmnopqrstuvwxyz',
  Uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  Numbers: '0123456789',
  Symbols: '!@#$%^&*()-_=+[]{}:,.?',
}
export type Options = Record<keyof typeof alphabets, boolean>
export const defaultOptions: Options = { Lowercase: true, Uppercase: true, Numbers: true, Symbols: true }
export type Random = (size: number) => Promise<Uint8Array>

// Reject excess byte values to avoid modulo bias, then reject passwords
// missing a selected class. All acceptable passwords are equally likely.
export async function generate(length: number, options: Options, random: Random) {
  const classes = (Object.keys(alphabets) as (keyof Options)[])
    .filter((k) => options[k])
    .map((k) => alphabets[k])
  if (!classes.length || !Number.isInteger(length) || length < 12 || length > 64)
    throw new Error('Invalid options')
  const chars = classes.join('')
  const limit = 256 - (256 % chars.length)
  let result = ''
  for (let attempt = 0; attempt < 32; attempt++) {
    const bytes = await random(256)
    try {
      for (const b of bytes) {
        if (b >= limit) continue
        result += chars[b % chars.length]
        if (result.length === length) {
          if (classes.every((group) => [...result].some((c) => group.includes(c)))) return result
          result = ''
        }
      }
    } finally {
      bytes.fill(0)
    }
  }
  throw new Error('Generation failed')
}
