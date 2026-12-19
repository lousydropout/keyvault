# 0.7.0 release follow-up · December 19

These checks use the [signed candidate’s matching extracted ZIP](2026-12-19-candidate.md) from c1945ed on Linux. The ZIP SHA-256 is `67160612ce870950f288565ae4e08c68ec0970bab8d69c51240985e772f84d48`. Use synthetic records in isolated profiles. The broader [journey record](2026-12-18-journeys.md) still applies to variants without newer evidence.

## B07, B10 and D05 · Restart during an edit/delete conflict

Two independent profiles start at the same GitHub revision. B loses provider access, changes a login and adds another. Close the entire browser, restart with the same profile, unlock and verify sync is paused. A publishes the opposite change. Reconnect B and verify that conflict review blocks writes until the user chooses a version. Compare both browsers with a third, freshly restored profile.

| First published by A | Pending in B | B chooses | Expected and observed on all three profiles | Chromium | Brave |
|---|---|---|---|---|---|
| Delete | Edit | This device | Edited login and OTP control present | Passed | Passed |
| Delete | Edit | GitHub | Login absent | Passed | Passed |
| Edit | Delete | This device | Login absent | Passed | Passed |
| Edit | Delete | GitHub | Edited login and OTP control present | Passed | Passed |

Each run preserved the unrelated login and wrote one resolution batch. The password stayed hidden on the initial conflict screen. These tests use the GitHub fixture. Live simultaneous pushes remain open. The first harness used browser offline mode, which did not stop a mocked route from responding. The revised harness rejects that profile’s routes until reconnect.

Run from the repository root with KEYVAULT_DIST pointing to the extracted ZIP. Repeat with KEYVAULT_BROWSER pointing to Brave.

```bash
for order in --delete-first --edit-first; do
  for choice in --keep-local --keep-remote; do
    node frontend/test/e2e/github-vault.mjs --edit-delete "$order" "$choice" || exit 1
  done
done
```

## A03 and D03 · System clipboard

**Passed in Chromium and Brave** using the real clipboard of a disposable X11 display. Revealing and hiding a recovery code preserved a sentinel. Explicit copy selected the correct code, username and password. Locking removed the copy control. Both browsers left the last copied password in the clipboard after lock. Use Fill when available and clear clipboard history separately. This test does not cover third-party clipboard managers or other operating systems.

Run `node frontend/test/e2e/clipboard.mjs` with the same environment on Linux with xvfb-run, xauth, xclip and dbus-run-session. The script starts its own display and prints no clipboard values.

## Interruptions during setup, logout and backup checks

All three checks passed in Chromium and Brave with the same extracted ZIP. Use the environment above and run the commands below from the repository root. The storage tests use simulated providers.

| Journey | Test | Expected and observed |
|---|---|---|
| A06 | `node frontend/test/e2e/protection.mjs` | Start removing a passphrase, enter the current passphrase and acknowledge the warning. Close the document before saving. Reopen in the same browser. Hourly protection and the encrypted header stayed unchanged. The passphrase field was empty and the checkbox cleared. |
| A11 | `node frontend/test/e2e/github-vault.mjs --independent` | Hold the provider response after accepting an edit. Review logout, check the pending-change warning and confirm. Release the response. A fresh profile recovered the edit. The old profile retained no local or session entries and remained on setup after reload. Exactly one write occurred. |
| C07 | `node frontend/test/e2e/github-vault.mjs --backups` | Delay S3 reads during a manual deep check. The weekly schedule and check type were disabled. The schedule became editable after completion and could be switched off. Both backups matched. No remote writes occurred. |

The first C07 harness intercepted the same request twice. Moving the delay into the cloud fixture let the existing route handle the request once. C07 covers the manual check. Changing the schedule while an automatic check runs remains a separate variant.
