import { bufferToBase64, base64ToBuffer } from "../../shared/vaultCrypto.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { privateDirectory, store, unlock } from "../src/vault.ts";

test("private storage verifies the provider, token integrity and passphrase", async (t) => {
  const root = privateDirectory(mkdtempSync(join(tmpdir(), "kv-vault-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "github.json");
  const password = "test only phrase for key wrapping";
  const token = "synthetic-secret";
  await assert.rejects(store(root, "github", password, "header\r\nmore"));
  await assert.rejects(store(root, "github", "short", token));
  await store(root, "github", password, token);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const text = readFileSync(file, "utf8");
  assert.equal(text.includes(token), false);
  assert.equal(text.includes(password), false);
  assert.equal(await unlock(root, "github", password), token);
  await assert.rejects(unlock(root, "github", "wrong password"));
  copyFileSync(file, join(root, "vercel.json"));
  await assert.rejects(unlock(root, "vercel", password));
  const box = JSON.parse(text);
  box.data = (box.data[0] === "a" ? "b" : "a") + box.data.slice(1);
  writeFileSync(file, JSON.stringify(box));
  await assert.rejects(unlock(root, "github", password));
  chmodSync(root, 0o755);
  assert.throws(() => privateDirectory(root));
});

test("shared vault encoding handles large browser backups and partial chunks", () => {
  const bytes = Uint8Array.from({ length: 1024 * 1024 + 7 }, (_, i) => i % 256);
  const text = bufferToBase64(bytes.buffer);
  assert.equal(text, Buffer.from(bytes).toString("base64"));
  assert.deepEqual(new Uint8Array(base64ToBuffer(text)), bytes);
});
