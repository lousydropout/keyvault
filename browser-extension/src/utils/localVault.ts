import { clearRememberedKeys, remember, forget, recall } from "./rememberedKey";
import { duration, idleTimeout, intervals, sessionField, validGrant, type Frequency } from "./unlockPolicy";
import { advanceSession, sessionId } from "./vaultSession";
export { sessionId };
import browser from "webextension-polyfill";
import { generateKey, unwrapKey, wrapKey, base64ToBuffer, bufferToBase64 } from "./encryption";

export const HEADER = "localVaultV1";
export const TIMED_ACCESS = "keyvaultTimedAccess";
export const detectionField = "messageOriginsV1";
export const iconModeField = "siteIconModeV1";
export const backupHealthField = "backupHealthV1";
// Keep legacy helper data covered by vault protection and logout.
const inboxField = "localTransferInboxV1";
const pendingS3Field = "pendingS3V1";
export const incomingConnectionsField = "incomingConnectionsV1";
const fields = [backupHealthField, incomingConnectionsField, pendingS3Field, inboxField, iconModeField, detectionField, "localContactsV1", "githubPrimaryV1", "automaticCacheV1", "syncSigningV1", "publicationV1", "syncJournalV1", "jwk", "pendingCreds", "credsByUrl", "credentials", "keypairs",
  "secretShares", "private_key", "githubRepos", "credToBeEdited"];
export const protectedField = (key: string) => fields.includes(key);
type PasswordHeader = { version: 1; password: string; recovery: string; id?: string; frequency?: Exclude<Frequency, "device">; proof?: Box };
type Header = PasswordHeader | { version: 2; id: string; frequency: "device"; proof: Box };
type Box = { sealed: 1; iv: string; data: string };
// The shared writer must reject new fields until their storage policy is explicit.
// "encrypteds" already contains the wallet's encrypted wire envelopes.
const metadata = new Set(["step", "pubkey", "chainId", "enabledChainIds", "numEntries", "devMode",
  "modified", "modifiedEncrypteds", "encrypteds", "passkeyMode", "passkeyPopup"]);
// Only accept immutable boxes produced for this field during this session.
const prepared = new WeakMap<Box, { field: string; session: number }>();
const vaultLock = "keyvault:local-vault";
type OpenVault = { key: CryptoKey; header: Header; start: number };
let active: OpenVault | null = null;
const identity = (header: Header) => header.version === 1 ? header.id ?? header.recovery : header.id;
const policy = (header: Header): Frequency => header.frequency ?? "idle";
// Both stores must agree on this particular unlock. A marker left behind by
// an expired session cannot authorize a renewal interrupted between writes.
const timedAccess = (header: Header, start: number) => identity(header) + "/" + start;
export const vaultFrequency = () => active ? policy(active.header) : "idle";
// Idle time belongs to this open panel only. A suspended document may receive
// input or finish a pending operation before its timeout callback can run.
function activate(key: CryptoKey, header: Header, start: number) {
  active = { key, header, start: policy(header) === "idle" ? Date.now() : start };
  advanceSession();
}
export function remainingTime() {
  if (!active) return 0;
  const frequency = policy(active.header);
  return active.start + (frequency === "idle" ? idleTimeout : duration(frequency)) - Date.now();
}
export function sessionExpired(now = Date.now()) {
  if (!active) return false;
  const frequency = policy(active.header);
  if (frequency === "idle") return now < active.start || now - active.start >= idleTimeout;
  return !!duration(frequency) && !validGrant(frequency, active.start, now);
}
export function recordActivity() {
  const now = Date.now();
  if (active && policy(active.header) === "idle" && !sessionExpired(now)) active.start = now;
}
export const sameVault = (candidate: unknown) => !!active && !!candidate &&
  active.header.version === (candidate as Header).version && policy(active.header) === policy(candidate as Header) &&
  identity(active.header) === identity(candidate as Header) &&
  (active.header.version === 2 || active.header.recovery === (candidate as PasswordHeader).recovery);
export function closeVault() { active = null; advanceSession(); }

export const newRecoveryCode = () => bufferToBase64(crypto.getRandomValues(new Uint8Array(32)).buffer);

function params(field: string, iv: ArrayBuffer) {
  return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("keyvault/local/v1/" + field) };
}
async function seal(key: CryptoKey, field: string, value: unknown): Promise<Box> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  try {
    const data = await crypto.subtle.encrypt(params(field, iv.buffer), key, bytes);
    return { sealed: 1, iv: bufferToBase64(iv.buffer), data: bufferToBase64(data) };
  } finally { bytes.fill(0); }
}
async function open(key: CryptoKey, field: string, value: unknown) {
  const box = value as Box;
  if (box?.sealed !== 1) throw new Error("Invalid protected record");
  const plain = await crypto.subtle.decrypt(params(field, base64ToBuffer(box.iv)), key, base64ToBuffer(box.data));
  try { return JSON.parse(new TextDecoder().decode(plain)) as unknown; }
  finally { new Uint8Array(plain).fill(0); }
}
export async function protect(field: string, value: unknown) {
  if (!active || sessionExpired()) throw new Error("Vault locked");
  const session = sessionId();
  const box = Object.freeze(await seal(active.key, field, value));
  prepared.set(box, { field, session });
  return box;
}
export async function reveal(field: string, value: unknown) {
  if (!active || sessionExpired()) throw new Error("Vault locked");
  if (value === undefined) return;
  const session = sessionId();
  const result = await open(active.key, field, value);
  if (session !== sessionId() || sessionExpired()) throw new Error("Vault session ended");
  return result;
}

export async function hasVault() {
  const result = await browser.storage.local.get([HEADER]);
  return result[HEADER] !== undefined;
}

// Serialize only the final storage write with setup and logout. A different
// panel can still have the old key until it receives the storage change event.
// Each settings change also rotates the header ID, invalidating stale writers.
async function checkSession(session: number) {
  const header = (await browser.storage.local.get(HEADER))[HEADER] as Header | undefined;
  if (!active || session !== sessionId() || !header || !sameVault(header) || sessionExpired())
    throw new Error("Vault session ended");
}

export function saveVaultData(area: "local" | "session", values: Record<string, unknown>, current?: () => boolean) {
  const session = sessionId();
  const updates = { ...values };
  return navigator.locks.request(vaultLock, async () => {
    await checkSession(session);
    // An import can be abandoned while sealing the batch or waiting for this lock.
    if (current && !current()) throw new Error("Operation cancelled");
    for (const [field, value] of Object.entries(updates)) {
      if (protectedField(field)) {
        const record = prepared.get(value as Box);
        if (record?.field !== field || record.session !== session) throw new Error("Expected protected vault data");
      } else if (typeof value !== "string" || !(area === "session" ? field === "view" : metadata.has(field))) {
        throw new Error("Unclassified storage field");
      }
    }
    await browser.storage[area].set(updates);
  });
}

export function logoutVault() {
  const session = sessionId();
  return navigator.locks.request(vaultLock, async () => {
    await checkSession(session);
    closeVault();
    // Clear transient views and edits first. If this fails, keep the complete
    // encrypted vault and its header together so the user can unlock and retry.
    await browser.storage.session.clear();
    await browser.storage.local.clear();
    await clearRememberedKeys();
  });
}

// Called before awaiting UI work so a manual lock invalidates in-flight actions.
export function lockVault(expired = false) {
  const previous = active;
  closeVault();
  if (!previous) return Promise.resolve();
  const frequency = policy(previous.header);
  const field = sessionField(frequency);
  // Submit revocation to the browser synchronously, before a panel close can
  // interrupt a Web Lock or IndexedDB transaction. An expired timer must
  // never revoke a newer unlock from a different panel.
  if (field) return browser.storage.session.remove(field);
  if (!duration(frequency)) return Promise.resolve();
  const revoke = !expired && browser.storage.local.remove(TIMED_ACCESS);
  const cleanup = navigator.locks.request(vaultLock, () =>
    forget(identity(previous.header), frequency, previous.start));
  return Promise.all([revoke, cleanup]);
}

type Values = Record<string, unknown>;
async function checkData(stored: Values, key: CryptoKey, header: Header) {
  if (header.proof && await open(key, "profile/" + policy(header), header.proof) !== identity(header)) throw new Error("Wrong local key");
  for (const field of fields) {
    if (stored[field] !== undefined) await open(key, field, stored[field]);
  }
}

async function storeHeader(header: Header, key: CryptoKey, changes: Values, started: number) {
  if (sessionId() !== started || sessionExpired()) throw new Error("Unlock cancelled");
  const start = await remember(identity(header), policy(header), key);
  try {
    if (sessionId() !== started || sessionExpired()) throw new Error("Unlock cancelled");
    const access = duration(policy(header)) ? { [TIMED_ACCESS]: timedAccess(header, start) } : {};
    await browser.storage.local.set({ ...changes, ...access, [HEADER]: header });
  } catch (error) {
    await forget(identity(header), policy(header));
    throw error;
  }
  if (sessionId() !== started) {
    if (policy(header) !== "device") await forget(identity(header), policy(header));
    throw new Error("Unlock cancelled");
  }
  activate(key, header, start);
}

function validateProtection(frequency: Frequency, password: string, code: string) {
  if (frequency === "device") return;
  if (!Object.prototype.hasOwnProperty.call(intervals, frequency)) throw new Error("Invalid frequency");
  if (password.length < 15) throw new Error("Choose a longer passphrase");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(code)) throw new Error("Invalid recovery code");
}

async function makeHeader(frequency: Frequency, key: CryptoKey, password: string, code: string): Promise<Header> {
  validateProtection(frequency, password, code);
  const id = crypto.randomUUID();
  const proof = await seal(key, "profile/" + frequency, id);
  if (frequency === "device") return { version: 2, frequency, id, proof };
  return { version: 1, id, frequency, proof, password: await wrapKey(key, password), recovery: await wrapKey(key, code) };
}

// Changing the protection boundary rotates the local data key. The vault's
// sync/backup keys are contents of the local vault and remain unchanged.
async function rekey(stored: Values, key: CryptoKey, previous?: CryptoKey) {
  const changes: Values = {};
  for (const field of fields) {
    if (stored[field] === undefined) continue;
    if (!previous && (stored[field] as Box)?.sealed) throw new Error("Missing vault header");
    const value = previous ? await open(previous, field, stored[field]) : stored[field];
    const box = await seal(key, field, value);
    await open(key, field, box);
    changes[field] = box;
  }
  return changes;
}

export async function resumeVault(): Promise<"create" | "unlock" | "open"> {
  const started = sessionId();
  return navigator.locks.request(vaultLock, async () => {
    const stored = await browser.storage.local.get([HEADER, TIMED_ACCESS, ...fields]);
    const header = stored[HEADER] as Header | undefined;
    if (header === undefined) return "create";
    if (header.version === 1 && (!header.id || !header.proof || policy(header) === "idle")) return "unlock";
    if (!header.id || !header.proof || (header.version !== 1 && header.version !== 2)) throw new Error("Invalid header");
    try {
      const grant = await recall(header.id, policy(header));
      if (!grant) throw new Error("No remembered key");
      if (duration(policy(header)) && stored[TIMED_ACCESS] !== timedAccess(header, grant.start)) {
        await forget(header.id, policy(header));
        return "unlock";
      }
      await checkData(stored, grant.key, header);
      if (sessionId() !== started) throw new Error("Unlock cancelled");
      activate(grant.key, header, grant.start);
      return "open";
    } catch (error) {
      if (header.version === 2) throw error;
      return "unlock";
    }
  });
}

export async function unlockVault(mode: "create" | "unlock" | "recover",
  password: string, code = "", frequency: Frequency = "idle", replacement = "") {
  const started = sessionId();
  await navigator.locks.request(vaultLock, async () => {
    const stored = await browser.storage.local.get([HEADER, ...fields]);
    const header = stored[HEADER] as Header | undefined;
    if (mode === "create") {
      if (header !== undefined) throw new Error("Vault already exists");
      const key = await generateKey();
      await storeHeader(await makeHeader(frequency, key, password, code), key, await rekey(stored, key), started);
      return;
    }
    if (header?.version !== 1) throw new Error("Invalid vault header");
    if (mode === "recover") {
      validateProtection("idle", password, code);
      validateProtection("idle", password, replacement);
      if (code === replacement) throw new Error("Choose a fresh recovery code");
    }
    const key = mode === "recover" ? await unwrapKey(header.recovery, code) : await unwrapKey(header.password, password);
    await checkData(stored, key, header);
    if (started !== sessionId()) throw new Error("Unlock cancelled");
    if (mode === "recover") {
      // Replace both wrappers and the key they protect in one local write.
      const fresh = await generateKey();
      const next = await makeHeader("idle", fresh, password, replacement);
      const changes = await rekey(stored, fresh, key);
      await browser.storage.session.remove("credToBeEdited");
      await storeHeader(next, fresh, changes, started);
      await forget(identity(header), policy(header));
      return;
    }
    // Revoking the optional permission must never strand a protected vault.
    if (header.frequency === "screen" && !await chrome.permissions.contains({ permissions: ["idle"] })) {
      const id = crypto.randomUUID();
      await storeHeader({ ...header, frequency: "idle", id, proof: await seal(key, "profile/idle", id) }, key, {}, started);
      await forget(identity(header), policy(header));
      return;
    }
    const start = await remember(identity(header), policy(header), key);
    try {
      if (duration(policy(header))) await browser.storage.local.set({ [TIMED_ACCESS]: timedAccess(header, start) });
      if (started !== sessionId()) throw new Error("Unlock cancelled");
    } catch (error) {
      await forget(identity(header), policy(header));
      throw error;
    }
    activate(key, header, start);
  });
}

export async function changeProtection(frequency: Frequency, password: string, code = "") {
  const session = sessionId();
  await navigator.locks.request(vaultLock, async () => {
    await checkSession(session);
    const previous = active!;
    const header = previous.header;
    const verified = header.version === 1 ? await verifiedKey(password) : undefined;
    if (header.version === 1 && verified && frequency !== "device" && !code) {
      if (!Object.prototype.hasOwnProperty.call(intervals, frequency)) throw new Error("Invalid frequency");
      const id = crypto.randomUUID();
      await storeHeader({ ...header, frequency, id, proof: await seal(verified, "profile/" + frequency, id) }, verified, {}, session);
    } else {
      const stored = await browser.storage.local.get(fields);
      const key = await generateKey();
      const next = await makeHeader(frequency, key, password, code);
      // This transient selection is sealed with the old key. Keeping it
      // would prevent opening the next edit until the browser restarts.
      await browser.storage.session.remove("credToBeEdited");
      await storeHeader(next, key, await rekey(stored, key, previous.key), session);
    }
    await forget(identity(header), policy(header));
  });
}

// Verify against the key of this exact open session without unlocking a
// different vault or extending the lifetime of its active key.
export async function verifyPassphrase(password: string) {
  await verifiedKey(password);
}
async function verifiedKey(password: string) {
  const session = sessionId();
  if (!active || sessionExpired()) throw new Error("Vault locked");
  const proof = await seal(active.key, "passkey-verification", crypto.randomUUID());
  const stored = await browser.storage.local.get([HEADER]);
  const header = stored[HEADER] as Header;
  if (header.version !== 1 || !sameVault(header)) throw new Error("Vault changed");
  const key = await unwrapKey(header.password, password);
  await open(key, "passkey-verification", proof);
  if (!active || session !== sessionId() || sessionExpired()) throw new Error("Vault session ended");
  return key;
}

// Authorize one synchronous download, never a reusable grant. A passphrase-free
// confirmation is valid only for a device header in the original session.
export async function exportSensitive(session: number, proof: { password: string } | { deviceConfirmed: true },
  download: () => void, prepare?: () => Promise<() => void>) {
  if (!active || sessionId() !== session || sessionExpired()) throw new Error("Vault session ended");
  if (active.header.version === 1) {
    if (!("password" in proof) || !proof.password) throw new Error("Passphrase required");
    await verifyPassphrase(proof.password);
  } else if (!("deviceConfirmed" in proof) || proof.deviceConfirmed !== true) {
    throw new Error("Confirmation required");
  }
  // Authorize before decrypting the export. Recheck the session under the
  // vault lock after asynchronous preparation, immediately before release.
  const release = prepare ? await prepare() : download;
  await navigator.locks.request(vaultLock, async () => {
    await checkSession(session);
    if (sessionId() !== session || sessionExpired()) throw new Error("Vault session ended");
    release();
  });
}
