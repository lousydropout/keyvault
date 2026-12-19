import browser from "webextension-polyfill";
import { CREDS_BY_URL, PENDING_CREDS } from "../constants/hookVariables";
import { encryptEntries, flattenCredsByUrl, getCredsByUrl, isPasswordAdditionCred,
  type Cred, type CredsByUrl, type PasswordAdditionCred } from "./credentials";
import { protect, reveal, sessionExpired, sessionId } from "./localVault";
import type { Otp } from "./otp";

function check(session: number) {
  if (session !== sessionId() || sessionExpired()) throw new Error("Vault session ended");
}

async function decode<T>(data: Record<string, unknown>, field: string, fallback: T): Promise<T> {
  const value = await reveal(field, data[field]);
  return value === undefined ? fallback : typeof value === "string" ? JSON.parse(value) : value as T;
}

export async function readPending() {
  const session = sessionId();
  const rows = await decode<Cred[]>(await browser.storage.local.get(PENDING_CREDS), PENDING_CREDS, []);
  check(session);
  return rows;
}

// Manual uploads keep only a pending count in the UI. Re-read and encrypt at click time.
export async function preparePending(key: CryptoKey | null, count: number) {
  const session = sessionId();
  const pending = await readPending();
  if (pending.length !== count) throw new Error("Pending changes updated");
  if (!count) return [];
  if (!key) throw new Error("Missing vault key");
  const encrypted = await encryptEntries(key, pending);
  check(session);
  return [encrypted];
}

// The existing local format seals each collection as a unit. Read one snapshot,
// discard superseded revisions, and never give the full collections to the list.
export async function readLatest() {
  const session = sessionId();
  const data = await browser.storage.local.get([CREDS_BY_URL, PENDING_CREDS]);
  const confirmed = await decode<CredsByUrl>(data, CREDS_BY_URL, {});
  const pending = await decode<Cred[]>(data, PENDING_CREDS, []);
  check(session);
  return flattenCredsByUrl(getCredsByUrl([...Object.values(confirmed).flat(2), ...pending]));
}

type Box = Awaited<ReturnType<typeof protect>>;
const field = (login: Pick<PasswordAdditionCred, "id" | "timestamp">, kind: string) =>
  "panel/" + kind + "/" + login.id + "/" + login.timestamp;

// Explicit allowlist. No plaintext notes, passwords, OTP seeds, user handles or
// passkey private keys in React props, callback closures or search results.
// The boxes live in this panel only and are never persisted or synced.
export async function indexLogin(login: PasswordAdditionCred) {
  const session = sessionId();
  const { id, timestamp, url, username, password, description, passkeys, otp } = login;
  const entry = {
    id, timestamp, url, username, linkedSites: login.linkedSites, session, hasPassword: !!password,
    hasFields: !!login.formFields?.length, hasMappings: !!login.formFields?.some(row => row.fill),
    passkeys: passkeys?.map(({ id, rpId, username, createdAt }) => ({ id, rpId, username, createdAt })),
    sealed: await protect(field(login, "login"), login),
    note: description ? await protect(field(login, "note"), description) : undefined,
    otp: otp && {
      type: otp.type, period: otp.type === "totp" ? otp.period : undefined,
      sealed: await protect(field(login, "otp"), otp),
    },
  };
  check(session);
  return entry;
}

export type LoginSummary = Awaited<ReturnType<typeof indexLogin>>;

async function unseal<T>(entry: LoginSummary, kind: string, box: Box): Promise<T> {
  check(entry.session);
  const value = await reveal(field(entry, kind), box);
  check(entry.session);
  return value as T;
}
export const openLogin = (entry: LoginSummary) => unseal<PasswordAdditionCred>(entry, "login", entry.sealed);
export function openOtp(entry: LoginSummary) {
  if (!entry.otp) throw new Error("No authenticator");
  return unseal<Otp>(entry, "otp", entry.otp.sealed);
}

export async function buildIndex(current: () => boolean) {
  const logins = (await readLatest()).filter(isPasswordAdditionCred).reverse();
  const index: LoginSummary[] = [];
  // Bound the number of in-flight crypto jobs. Drop processed rows as we go.
  while (logins.length) {
    if (!current()) throw new Error("Index cancelled");
    index.push(...await Promise.all(logins.splice(-16).reverse().map(indexLogin)));
  }
  return index.sort((a, b) => a.url.localeCompare(b.url) || a.username.localeCompare(b.username));
}

export async function matchingNotes(entries: LoginSummary[], query: string, current: () => boolean) {
  const ids = new Set<number>();
  for (const entry of entries) {
    if (!current()) break;
    if (entry.note && (await unseal<string>(entry, "note", entry.note)).toLowerCase().includes(query))
      ids.add(entry.id);
  }
  return ids;
}
