import { local } from "./vaultFixture";
import "./solidFixture";
import { applyConnections, primaryField } from "@/github/storage";
import { location } from "@/storage/objects";
import type { CloudAccess } from "@/storage/types";
import { fileLimit, openFile, sealFile } from "@/storage/connectionFile";
import { incomingConnections, listConnections, readConnections, stageConnections, validateConnections, type ConnectionTransfer } from "@/storage/connectionTransfer";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { button, click, startVault } from "./panelFixture";
import { createVaultBackup, openVaultKeys, transferKeyFor } from "@/sync/vaultKeys";
import { closeVault, incomingConnectionsField, protect, resumeVault } from "@/utils/localVault";
import { SolidScreen } from "@/components/SolidScreen";
import { mountConnectionFiles } from "@/side_panel/SyncConnections.solid";

const permission = vi.fn();
let key: CryptoKey, other: CryptoKey;
beforeEach(async () => {
  await startVault();
  const backup = await createVaultBackup();
  key = (await openVaultKeys(backup)).key;
  other = (await openVaultKeys(backup)).key;
  permission.mockReset().mockResolvedValue(true);
  vi.stubGlobal("chrome", { permissions: { request: permission } });
});

const primary = { role: "primary" as const, count: 0, digest: "a".repeat(64),
  repo: { id: 42, branch: "main", owner: "alice", name: "test-private" }, access: "example-token" };
async function connections(): Promise<ConnectionTransfer> {
  return { kind: "sync-v1", connections: [primary, {
    role: "backup", repo: await location({ kind: "s3", region: "us-east-1", url: "https://s3.example.test/demo" }),
    count: 0, digest: primary.digest, access: { kind: "s3", id: "test-key", secret: "example-secret" },
  }, {
    role: "backup", repo: await location({ kind: "s3", region: "us-west-2", url: "https://second.example.test/vault" }), count: 0, digest: primary.digest,
    access: { kind: "s3", id: "other", secret: "example-other" },
  }] };
}

it("encrypts all destinations and tokens into a separate file usable only with the same vault key", async () => {
  const data = await connections();
  const file = await sealFile(key, data);
  const text = JSON.stringify(file);
  expect(text).not.toMatch(/example-|alice|second.example|s3.example|test-key|test-private/);
  expect((await sealFile(key, data)).iv).not.toBe(file.iv);
  expect(await openFile(other, text)).toEqual(data);
  const wrong = await openVaultKeys(await createVaultBackup());
  await expect(openFile(wrong.key, text)).rejects.toThrow();
  const modified = (file.ciphertext[0] === "A" ? "B" : "A") + file.ciphertext.slice(1);
  await expect(openFile(key, JSON.stringify({ ...file, ciphertext: modified }))).rejects.toThrow();
  await expect(openFile(key, JSON.stringify({ ...file, format: "keyvault-vault" }))).rejects.toThrow();
  await expect(openFile(key, "x".repeat(fileLimit + 1))).rejects.toThrow();
  expect(transferKeyFor(key).extractable).toBe(false);
  expect(transferKeyFor(key)).not.toBe(key);
});

it("validates provider, endpoint and role before saving a transferred connection", async () => {
  const [, s3, alternate] = (await connections()).connections;
  for (const rows of [[], [primary, primary], [s3, s3], [alternate, primary], [{ ...primary, role: "backup" }],
    [{ ...s3, access: { kind: "drive" } }], [{ ...s3, count: -1 }], [{ ...s3, digest: "bad" }],
    [{ ...s3, repo: { ...s3.repo, destination: { ...s3.repo.destination, url: "http://example.test" } } }]]) {
    expect(() => validateConnections({ kind: "sync-v1", connections: rows })).toThrow();
  }
  expect(validateConnections({ kind: "sync-v1", connections: [{ ...primary, unexpected: true }] }).connections)
    .toEqual([primary]);
});

it("exports all connections and rejects an incomplete or changed selection", async () => {
  const [, s3, alternate] = (await connections()).connections;
  const point = { count: 0, digest: primary.digest, verified: {} };
  const config = { vault: "vault", repo: primary.repo, token: primary.access, checked: 0, point,
    backups: [s3, alternate].map(row => ({ repo: row.repo, access: row.access as CloudAccess, point, checked: 0 })) };
  const { rows, complete } = listConnections(config);
  expect(complete).toBe(true);
  expect(rows.map(r => r.role)).toEqual(["primary", "backup", "backup"]);
  const legacy = { ...config.backups[0], repo: await location({ kind: "drive", account: "123" }),
    access: { kind: "drive", token: "legacy-token" } as const };
  const preview = listConnections({ ...config, backups: [legacy] });
  expect(preview.complete).toBe(false);
  expect(JSON.stringify(preview)).not.toContain("legacy-token");
  expect(rows[2].url).toBe("https://second.example.test/vault");
  expect(JSON.stringify(rows)).not.toMatch(/example-token|example-secret|test-key/);
  local[primaryField] = await protect(primaryField, JSON.stringify(config));
  expect((await readConnections(primaryField, "vault", rows)).connections).toHaveLength(3);
  await expect(readConnections(primaryField, "vault", rows.slice(0, 2))).rejects.toThrow();
  await expect(readConnections(primaryField, "different", rows)).rejects.toThrow();
  expect(listConnections({ ...config, token: null }).complete).toBe(false);
});

it("keeps pending imports encrypted until explicitly applied or discarded", async () => {
  const keys = await openVaultKeys(await createVaultBackup());
  await stageConnections(keys.scope.vault, await connections(), () => {});
  expect(local[incomingConnectionsField]).toMatchObject({ sealed: 1 });
  expect(JSON.stringify(local)).not.toMatch(/example-|test-private/);
  expect(local[primaryField]).toBeUndefined();
  await expect(stageConnections("other", await connections(), () => {})).rejects.toThrow();
  render(<SolidScreen mount={mountConnectionFiles} props={{ keys, download: vi.fn() }} />);
  await screen.findByText("Review sync connections");
  expect(document.body.textContent).not.toMatch(/example-token|example-secret|test-key/);
  click("Discard connections");
  await screen.findByText("Pending connections discarded.");
  expect(permission).not.toHaveBeenCalled();
  expect(await incomingConnections().update(d => d.pending)).toBeUndefined();
});

it.each(["s3", "alternate"])("requires approval before switching to a transferred %s primary and leaves settings alone if permission is denied", async kind => {
  const keys = await openVaultKeys(await createVaultBackup());
  const point = { count: 0, digest: primary.digest, verified: {} };
  const original = local[primaryField] = await protect(primaryField, JSON.stringify({
    repo: primary.repo, token: primary.access, checked: 0, point, vault: keys.scope.vault,
  }));
  const [, s3, alternate] = (await connections()).connections;
  const [first, second] = kind === "s3" ? [s3, alternate] : [alternate, s3];
  const data: ConnectionTransfer = { kind: "sync-v1", connections: [{ ...first, role: "primary" }, second] };
  const restored = await openFile(keys.key, JSON.stringify(await sealFile(keys.key, data)));
  expect(restored).toEqual(data);
  await stageConnections(keys.scope.vault, restored, () => {});
  render(<SolidScreen mount={mountConnectionFiles} props={{ keys, download: vi.fn() }} />);
  const approval = await screen.findByRole("checkbox", { name: "Change primary storage in this browser" });
  expect(button("Verify and apply")).toBeDisabled();
  expect(permission).not.toHaveBeenCalled();
  permission.mockResolvedValueOnce(false);
  fireEvent.click(approval);
  click("Verify and apply");
  await screen.findByText(/Allow access to the listed storage hosts/);
  expect(permission).toHaveBeenCalledWith({ origins: expect.arrayContaining([
    "https://s3.example.test/*", "https://second.example.test/*",
  ]) });
  expect(local[primaryField]).toEqual(original);
  expect(await incomingConnections().update(d => d.pending?.item)).toEqual(data);
});

it("refuses a stale or mismatched draft before any storage provider request", async () => {
  const keys = await openVaultKeys(await createVaultBackup());
  await stageConnections("another-vault", await connections(), () => {});
  const id = await incomingConnections().update(d => d.pending!.id);
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  await expect(applyConnections(keys, id, "github/42/main", () => true)).rejects.toThrow(/vault changed/);
  expect(network).not.toHaveBeenCalled();
  expect(local[primaryField]).toBeUndefined();
});

it.each(["current", "reopened"])("checks the session again after sealing connections (%s)", async state => {
  const keys = await openVaultKeys(await createVaultBackup());
  const point = { count: 0, digest: primary.digest, verified: {} };
  local[primaryField] = await protect(primaryField, JSON.stringify({
    repo: primary.repo, token: primary.access, checked: 0, point, vault: keys.scope.vault,
  }));
  const download = vi.fn();
  render(<SolidScreen mount={mountConnectionFiles} props={{ keys, download }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Export sync connections" }));
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  let resumed: string | undefined;
  const seal = vi.spyOn(crypto.subtle, "encrypt").mockImplementationOnce(async (...args) => {
    const result = await encrypt(...args);
    if (state === "reopened") {
      closeVault();
      resumed = await resumeVault();
    }
    return result;
  });
  click("Confirm download");
  if (state === "current") {
    await screen.findByRole("button", { name: "Export sync connections" });
    expect(download).toHaveBeenCalledOnce();
    const [file, name] = download.mock.calls[0];
    expect(name).toBe("keyvault_connections.encrypted.json");
    expect(JSON.stringify(file)).not.toContain(primary.access);
    expect((await openFile(keys.key, JSON.stringify(file))).connections[0].access).toBe(primary.access);
  } else {
    await screen.findByText(/Download failed/);
    expect(resumed).toBe("open");
    expect(download).not.toHaveBeenCalled();
  }
  expect(seal).toHaveBeenCalledOnce();
});
