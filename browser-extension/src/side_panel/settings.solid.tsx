/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, lazy, Loading, Show } from "solid-js";
import { createActor } from "xstate";
import { hardhat } from "viem/chains";
import { mountSolid } from "@/components/mountSolid";
import { createWorkflow } from "@/components/solidActor";
import { createField, createSelection, createWriter } from "@/components/solidStore";
import { ProtectionSettings } from "@/components/Protection.solid";
import { CREDS_BY_URL, MODIFIED_ENCRYPTEDS, PENDING_CREDS } from "@/constants/hookVariables";
import { importsMachine } from "@/machines/settings.machine";
import { enabledChainsHelpers } from "@/utils/enabledChainsUtils";
import { iconModeField } from "@/utils/localVault";
import type { IconMode } from "@/side_panel/iconAccess";
import { protectedStore } from "@/sync/browserJournal";
import type { Keys } from "@/sync/browserSync";
import { openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import type { GitHubRepo } from "@/utils/github";
import {
  type Cred, type CredsByUrl, flattenCredsByUrl, getCredsByUrl, isPasswordAdditionCred, mergeCredsByUrl,
} from "@/utils/credentials";
import { createPasskeyMode, createVaultKeys } from "./panelState";
import { WalletSettings, type WalletOptions } from "./walletSettings.solid";
import { SettingsFiles, downloadJSON } from "./settingsFiles.solid";
import type { CloudStatus } from "./logout.solid";
import { BrowserTransfer } from "./BrowserTransfer.solid";
import { VerifyBackups } from "./VerifyBackups.solid";
import { PasskeySettings, SiteIconSettings } from "./preferences.solid";

const BrowserImport = lazy(async () => ({ default: (await import("../components/BrowserImport.solid")).Wizard }));
const AuthenticatorTransfer = lazy(async () => ({
  default: (await import("../components/AuthenticatorTransfer.solid")).AuthenticatorTransfer,
}));

type Props = WalletOptions & { github?: CloudStatus; logout: (() => void) | null; keys: Keys | null };

function ImportLogins(props: { authenticators: boolean; github?: CloudStatus; keys: Keys | null; close: () => void }) {
  // Only an open import wizard needs both decrypted collections.
  const confirmed = createSelection(CREDS_BY_URL, {} as CredsByUrl, value => value);
  const pending = createSelection(PENDING_CREDS, [] as Cred[], value => value);
  const logins = createMemo(() => flattenCredsByUrl(mergeCredsByUrl(confirmed.value() ?? {}, getCredsByUrl(pending.value() ?? [])))
    .filter(isPasswordAdditionCred));
  return <Show when={confirmed.ready() && pending.ready()} fallback={confirmed.error() || pending.error()
    ? <p role="alert">Cannot read saved logins. Reopen the vault.</p> : <p role="status">Checking logins…</p>}>
    <Loading fallback={<p role="status">{props.authenticators ? "Loading authenticators…" : "Loading password import…"}</p>}>
      {props.authenticators
        ? <AuthenticatorTransfer logins={logins()} repo={props.github?.repo} vaultKey={props.keys?.key ?? null} download={downloadJSON} close={props.close} />
        : <BrowserImport logins={logins()} github={props.github} close={props.close} />}
    </Loading>
  </Show>;
}

function WalletPreferences(props: WalletOptions & { devMode: boolean }) {
  const ids = createField<number[]>("enabledChainIds", []);
  const enabled = createMemo(() => import.meta.env.MODE === "chrome"
    ? ids.value().filter(id => id !== hardhat.id) : ids.value());
  const repos = createWriter<GitHubRepo[]>("githubRepos", []);
  return <WalletSettings {...props} enabledChainIds={enabled()}
    addChain={id => ids.save(current => enabledChainsHelpers.addChainToArray(current, id))}
    removeChain={id => ids.save(current => enabledChainsHelpers.removeChainFromArray(current, id))}
    addRepo={repo => repos.save(current => [...current.filter(row => row.url !== repo.url), repo])}
    removeRepo={url => repos.save(current => current.filter(row => row.url !== url))} />;
}

function Icons() {
  const mode = createField<IconMode>(iconModeField, "manual");
  return <SiteIconSettings mode={mode.value()} write={mode.save} ready={mode.ready()} failure={mode.error()}/>;
}

export function Settings(props: Props) {
  const pending = createSelection(PENDING_CREDS, [] as Cred[], rows => rows.length);
  const modified = createWriter(MODIFIED_ENCRYPTEDS, false);
  const devMode = createField("devMode", false);
  const chains = createWriter<number[]>("enabledChainIds", []);
  const passkeys = createPasskeyMode();
  const popup = createField("passkeyPopup", true);
  const [transferOpen, setTransferOpen] = createSignal(false);
  const { state, transition } = createWorkflow(createActor(importsMachine));
  const wizard = () => state().matches("passwords") || state().matches("authenticators");
  const count = () => props.github?.pending ?? pending.value() ?? 0;

  function closeWizard() {
    const trigger = state().value;
    if (transition({ type: "CLOSE" })) requestAnimationFrame(() => document.getElementById("import-" + trigger)?.focus());
  }

  // SensitiveExport calls this only after authorization. The dashboard keeps
  // working keys, and only this short-lived callback reads the backup itself.
  async function prepareBackup() {
    const keys = props.keys;
    const backup = await protectedStore<VaultBackup | null>("jwk", null).update(value => value);
    if (!keys || !backup || (await openVaultKeys(backup)).scope.vault !== keys.scope.vault)
      throw new Error("Vault key changed");
    return () => {
      if (props.keys !== keys) throw new Error("Vault key changed");
      downloadJSON(backup, "format" in backup ? "keyvault_backup.json" : "encryption_key.json");
    };
  }

  return <Show when={!wizard()} fallback={<ImportLogins authenticators={state().matches("authenticators")}
    github={props.github} keys={props.keys} close={closeWizard}/>}>
    <main class="page">
      <div>
        <h1>Settings</h1>
        <p class="hint mt-1">{props.github ? (props.github.provider ?? "GitHub") + " · " + props.github.status : "Wallet vault"}
          {pending.ready() && count() !== 0 && " · Changes pending"}</p>
      </div>
      <ProtectionSettings/>
      <PasskeySettings mode={passkeys.mode()} save={passkeys.save} popup={popup.value()} savePopup={popup.save}
        ready={popup.ready()} error={passkeys.error() || popup.error()} />
      {import.meta.env.MODE !== "firefox" && <BrowserTransfer vaultKey={props.keys?.key ?? null} keys={props.github ? props.keys : null}/>}
      {props.github && <Icons/>}
      <Show keyed when={props.github && import.meta.env.MODE !== "firefox" && props.keys}>{keys => <VerifyBackups keys={keys}/>}</Show>
      {!props.github && <WalletPreferences onCloud={props.onCloud} onGitHub={props.onGitHub} canMove={props.canMove} devMode={devMode.value()}/>}
      <SettingsFiles keys={props.keys} github={props.github} pending={count()} loaded={pending.ready()}
        busy={state().matches("reading") || state().matches("merging")}
        open={transferOpen()} setOpen={setTransferOpen} transition={transition} modified={() => void modified.save(true)}
        prepareBackup={props.keys ? prepareBackup : undefined} devMode={devMode.value()} logout={props.logout}
        changeDevMode={enabled => {
          void devMode.save(enabled);
          if (!enabled) void chains.save(current => enabledChainsHelpers.removeChainFromArray(current, hardhat.id));
        }} />
    </main>
  </Show>;
}

export const mountSettingsPanel = mountSolid<Omit<Props, "keys">>(props => {
  const { keys } = createVaultKeys();
  return <Settings {...props()} keys={keys()} />;
});
