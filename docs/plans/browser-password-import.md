# Chrome and Brave password import

Implemented in the 0.6.1 source build. See the [user guide](../guide/keyvault-user-guide.md#import-passwords-from-chrome-or-brave) for instructions.

## Input and privacy

The [wizard](../../browser-extension/src/components/BrowserImport.tsx) reads a user-selected UTF-8 file locally. It requires no additional browser permissions. The [CSV reader](../../browser-extension/src/utils/csvRecords.ts) handles a UTF-8 byte order mark, reordered columns, quoted commas and newlines, and escaped double quotes. The browser import accepts up to 4 MiB and 10,000 nonempty data records. It requires unique column names, including url, username and password. An empty username is valid.

A missing header, invalid UTF-8 or broken quoting stops parsing. Records with the wrong column count, invalid addresses, embedded URL credentials, null characters in login fields or missing passwords are skipped. The preview lists the reason and source line. Passwords and notes remain hidden until revealed. Closing the wizard or locking the vault discards the preview. Users must remove the original CSV from disk.

## Matching and decisions

The [planner](../../browser-extension/src/utils/browserImport.ts) compares parsed HTTP or HTTPS origins and exact usernames. It normalizes URLs for comparison and retains the original URL in a new login. Only an exact normalized URL and username match can be updated. A different path on the same origin requires review. HTTP addresses remain ineligible for HTTPS fill.

- Equal URL, username, password and note in a file count as a repeat. A matching saved password with no new note is a duplicate.
- Different logins at the same origin with the same username require review, even if the conflict is entirely within the file.
- Only new logins are selected by default. Conflicts default to skipping the incoming row. The user may add a separate record or select one matching saved login to update. Each saved login can be updated once per import.
- An update creates a new revision, preserving identity, authenticators, counter, passkeys and existing notes. A distinct incoming note is appended. The name column is a fallback description for new logins.

## Confirmation and verification

The [login store](../../browser-extension/src/utils/loginStore.ts) locks the confirmed and pending records. Before appending any changes, Keyvault checks the session and compares the current revisions of every selected account to the preview. If they differ, the user must review a fresh preview. The batch goes into one encrypted local queue update. Normal GitHub or wallet sync handles the records afterward. The encrypted JSON restore path stays separate.

[Unit tests](../../browser-extension/src/utils/browserImport.test.ts) cover matching, limits and malformed files. Run `bun run test:browser-import` for the disposable Chromium test. To repeat with Brave, set `KEYVAULT_BROWSER` to the Brave executable. Run `bun run test:github-vault` for the mock GitHub save and fresh-profile restore test.
