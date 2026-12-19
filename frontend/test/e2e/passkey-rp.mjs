// Synthetic relying party. Each request gets a new challenge, including after restore.
import assert from "node:assert/strict";
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";

const bytes = data => Buffer.from(data, "base64url");
const hash = data => createHash("sha256").update(data).digest();

export function relyingParty(site) {
  let challenge;
  const request = (kind, id, rpId = "example.test", userVerification = "required", username = "alice") => {
    challenge = randomBytes(32).toString("base64url");
    return site.evaluate(({ kind, id, rpId, userVerification, username, nonce }) => {
      const challenge = Uint8Array.fromBase64(nonce, { alphabet: "base64url" });
      const list = id ? [{ type: "public-key", id: Uint8Array.fromBase64(id, { alphabet: "base64url" }) }] : [];
      const publicKey = kind === "create" ? {
        challenge, rp: { id: rpId, name: "Test" }, excludeCredentials: list,
        user: { id: new TextEncoder().encode(username), name: username, displayName: username },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }], extensions: { credProps: true },
      } : {
        challenge, rpId, userVerification,
        allowCredentials: list,
      };
      window.abort = new AbortController();
      window.result = navigator.credentials[kind]({ publicKey, signal: window.abort.signal }).then(credential => {
        if (!(credential instanceof PublicKeyCredential) || !(credential.rawId instanceof ArrayBuffer))
          throw new Error("Invalid WebAuthn response");
        if (kind === "create" && credential.response.getPublicKeyAlgorithm() !== -7)
          throw new Error("Invalid algorithm");
        return credential.toJSON();
      }, error => error.name);
    }, { kind, id, rpId, userVerification, username, nonce: challenge });
  };
  const result = async () => {
    const value = await site.evaluate(() => Promise.race([window.result, new Promise((_, reject) => {
      setTimeout(() => reject(new Error("WebAuthn result timed out")), 12000);
    })]));
    if (value?.response) assert.equal(JSON.parse(bytes(value.response.clientDataJSON)).challenge, challenge);
    return value;
  };
  return { request, result };
}

export function verifyAccount(registration, assertion, origin, username) {
  assert.equal(assertion.id, registration.id);
  const { authenticatorData, clientDataJSON, userHandle, signature } = assertion.response;
  assert.equal(bytes(userHandle).toString(), username);
  const client = JSON.parse(bytes(clientDataJSON));
  assert.equal(client.origin, origin);
  assert.equal(client.type, "webauthn.get");
  assert.equal(bytes(authenticatorData)[32] & 1, 1);
  assert.deepEqual(bytes(authenticatorData).subarray(0, 32), hash("example.test"));
  const publicKey = createPublicKey({ key: bytes(registration.response.publicKey), format: "der", type: "spki" });
  assert(verify("sha256", Buffer.concat([bytes(authenticatorData), hash(bytes(clientDataJSON))]), publicKey, bytes(signature)));
}

export async function observePanel(panel, origin) {
  // The popup hook alone does not mean the unlocked panel owns the request.
  await panel.evaluate(expected => {
    const connect = chrome.tabs.connect;
    chrome.tabs.connect = function (...args) {
      const port = connect.apply(this, args);
      if (port.name === "keyvault-passkeys") port.onMessage.addListener(message => {
        if (message.type === "ready" && message.origin === expected) {
          window.panelReady = true;
          chrome.tabs.connect = connect;
        }
      });
      return port;
    };
  }, origin);
}
