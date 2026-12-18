# Evidence for the [0.6.1 security audit](../2026-12-18-security-audit.md)

## Snapshot identity

The audit covers the local 18 December 2026 working tree on top of `a041c144895782e5ecaa4ec320300022ab265228`. This report was committed separately. The base commit alone will not reproduce the reviewed build. In particular, the batch encoder, GitHub test fixture, published snapshot test vector and content script regression tests were still untracked at review time.

| Manifest | Coverage | SHA-256 of the manifest |
|---|---|---|
| [source.sha256](source.sha256) | 221 files including the Chrome build inputs, shared code, selected integration and test files, cache, contract and root lockfiles | `8d9e01e70329c8ef6b24b8a72d747e484ebad55e8af82a5b2b2f05e3b8f6db10` |
| [chrome.sha256](chrome.sha256) | All 20 files in the unpacked Chrome output | `566893a05ba6391fc279919951e04750cae6a12ee7d6ec2507d765235bb3c8b7` |

From the repository root, use these commands with the matching source and build. Each manifest records the exact paths checked. The manifests identify the files used and do not attest to a release signature or a fresh dependency install.

```sh
sha256sum -c docs/reviews/2026-12-18-evidence/source.sha256
(cd browser-extension/dist && sha256sum -c ../../docs/reviews/2026-12-18-evidence/chrome.sha256)
```

## Checks run

Node 24.11.0, Bun 1.4.5, npm 11.6.4, Playwright 1.57.0 and Vite 7.3.8. The isolated source copy used the existing installed dependencies. Its Chrome build matched the local unpacked output byte for byte. Browser checks used that isolated output via `KEYVAULT_DIST`, transient profiles and synthetic credentials.

| Check | Observed result |
|---|---|
| `bun run typecheck:extension` | Passed |
| `bun run test` | 1,006 tests passed across the six suites below |
| Agent CLI | 15 passed |
| Cache | 13 passed |
| Browser extension | 645 passed |
| Frontend | 204 passed |
| Extension hooks | 92 passed |
| Local Hardhat contract | 37 passed |
| `(cd browser-extension && bun run build)` | Passed in the isolated copy |
| `node frontend/test/e2e/protection.mjs` | Passed. Protection changes, restart, recovery, logout and simulated lock signal |
| `node frontend/test/e2e/github-vault.mjs` | Passed. Mock GitHub, restore, migration, numbered files, tamper checks, merge and logout |
| `node frontend/test/e2e/authenticators.mjs` | Passed. OTP changes, passkey operations, denial, lock, navigation and HTTPS fill |
| `bun audit --json` | One high-severity Zod advisory |
| `npm audit --ignore-scripts --json` | Eleven high-severity package records linked to the same advisory |
| `npm audit --workspace=browser-extension --omit=dev --ignore-scripts --json` | Zero reported advisories |

Dependency audits used registry metadata. The five affected npm paths were development dependencies under Hardhat, hardhat-ethers, hardhat-keystore, hardhat-node-test-runner and hardhat-verify. See [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). No package updates or audit fixes were applied.

## Additional local integrity observations

The following check used the repository’s in-memory GitHub fixture, a newly generated disposable key and a public example HOTP seed. Save the code as `check.ts` in the matching `browser-extension` directory and run `bun check.ts` there. It does not read a browser profile or contact a service.

```ts
import { createVaultBackup, openVaultKeys } from "./src/sync/vaultKeys";
import { githubFixture } from "./src/github/__tests__/githubFixture";
import { initialize, synchronize, restore } from "./src/github/history";
import {
  basePasswordCred,
  flattenCredsByUrl,
  getCredsByUrl,
  updatePasswordCred,
} from "./src/utils/credentials";
import { parseOtp, advanceHotp } from "./src/utils/otp";
import { calculateDeltaEntries } from "./src/machines/multiChainSync.machine";
const repo = { owner: "test", name: "test", id: 1, branch: "main" };
const keys = await openVaultKeys(await createVaultBackup());
const otp = parseOtp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "hotp", "41");
const row = {
  ...basePasswordCred,
  url: "https://demo.test",
  username: "synthetic",
  password: "synthetic",
  timestamp: 1,
  id: 5,
  otp,
};
const { api, files } = githubFixture(repo);
const a = await initialize(api, repo, keys, [row]);
const initial = new Map(files);
const next = updatePasswordCred(row, { otp: advanceHotp(otp) });
const b = await synchronize(api, repo, keys, [row, next], a.point);
const local = [row, updatePasswordCred(row, { description: "offline edit" })];
const review = await synchronize(api, repo, keys, local, a.point);
if (!("conflicts" in review) || "conflicts" in b) throw new Error("Unexpected sync result");
console.log("conflicts", review.conflicts.length);
const resolved = await synchronize(api, repo, keys, local, a.point, {
  version: review.version,
  keep: { [review.conflicts[0].id]: "local" },
});
if ("conflicts" in resolved) throw new Error("Conflict still open");
const final = flattenCredsByUrl(getCredsByUrl((await restore(api, repo, keys)).rows))[0];
console.log(
  "HOTP initial / synchronized / after keeping offline edit:",
  otp.counter,
  next.otp.counter,
  final.otp.counter,
  "total rows",
  resolved.rows.length,
);
const copy = githubFixture(repo);
for (const [n, value] of initial) copy.files.set(n, value);
console.log(
  "existing checkpoint versus prior version:",
  await synchronize(copy.api, repo, keys, b.rows, b.point).then(
    () => "accepted",
    () => "rejected",
  ),
);
console.log(
  "fresh restore of prior version: rows",
  (await restore(copy.api, repo, keys)).rows.length,
);
console.log(
  "chain delta when counts equal",
  calculateDeltaEntries([{ iv: "example", ciphertext: "example" }], 1).length,
);
```

Observed output on the reviewed snapshot

```text
conflicts 1
HOTP initial / synchronized / after keeping offline edit: 41 42 41 total rows 4
existing checkpoint versus prior version: rejected
fresh restore of prior version: rows 1
chain delta when counts equal 0
```

The conflict result is a regression target. A corrected implementation should retain 42 for the same seed. The prior-version comparison shows what additional information a saved checkpoint supplies. The delta check exercises only the count-based decision and says nothing about an actual deployed chain. No OTP codes, vault keys, tokens, private records or raw browser logs are included.
