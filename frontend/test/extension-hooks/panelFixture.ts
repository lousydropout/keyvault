import { fireEvent, screen } from "@testing-library/react";
import { local } from "./vaultFixture";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { unlockVault } from "@/utils/localVault";
import { basePasswordCred, type Cred } from "@/utils/credentials";

export const origin = "https://example.test";
export const alice = { ...basePasswordCred, id: 13, timestamp: 1, url: origin,
  username: "alice", password: "mock-pass-191", description: "private memo" };
export const bob = { ...alice, id: 14, url: "https://work.test", username: "bob", password: "mock-pass-292" };

export const passkey = { id: "A".repeat(43), rpId: "example.test", username: "alice",
  userHandle: "AQ", privateKey: "A".repeat(86), createdAt: 1 };

// Start each mounted view with the actual vault migration and browser store hooks.
export async function startVault(rows: Cred[] = []) {
  local[PENDING_CREDS] = JSON.stringify(rows);
  await unlockVault("create", "", "", "device");
}

export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const click = (name: string | RegExp) => fireEvent.click(button(name));
export const change = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
