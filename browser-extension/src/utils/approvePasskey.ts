import { openLogin, type LoginSummary } from "./loginIndex";
import { createNewPasswordCred, updatePasswordCred, type PasswordAdditionCred } from "./credentials";
import { sessionId, sessionExpired, vaultFrequency, verifyPassphrase } from "./localVault";
import { withCurrentLogins } from "./loginStore";
import { createPasskey, matchesRequest, signPasskey, type PasskeyRequest } from "./passkeys";

function matchingKeys(logins: PasswordAdditionCred[], request: PasskeyRequest) {
  return logins.flatMap(login => login.passkeys ?? []).filter(key => matchesRequest(request, key));
}

export async function approvePasskey(request: PasskeyRequest, password: string, selection: string,
  base: LoginSummary | undefined, current: () => boolean, checkDocument: () => Promise<void>,
  freshUnlock = false) {
  const session = sessionId();
  function check() {
    if (sessionExpired() || session !== sessionId() || !current()) throw new Error("Cancelled");
  }
  async function checkTab() {
    check();
    await checkDocument();
    check();
  }
  const verified = vaultFrequency() === "idle" || request.requireVerification === true;
  if (verified && !freshUnlock) await verifyPassphrase(password);
  await checkTab();
  if (request.kind === "create") {
    const original = base && await openLogin(base);
    const { passkey, response } = await createPasskey(request, verified);
    await checkTab();
    await withCurrentLogins((logins, append) => {
      check();
      if (matchingKeys(logins, request).length) throw new Error("Excluded passkey");
      if (original) {
        append(updatePasswordCred(original, { passkeys: [...(original.passkeys ?? []), passkey] }), original);
      } else {
        append(createNewPasswordCred({
          url: request.origin, username: request.username, password: "", description: "", passkeys: [passkey],
        }));
      }
    });
    await checkTab();
    return response;
  } else {
    const key = await withCurrentLogins(logins =>
      matchingKeys(logins, request).find(key => key.id === selection));
    check();
    if (!key) throw new Error("Passkey removed");
    const response = await signPasskey(request, key, verified);
    await checkTab();
    return response;
  }
}
