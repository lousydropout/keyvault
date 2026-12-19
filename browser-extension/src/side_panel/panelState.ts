import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import { createField, createSelection, createSessionGuard } from "@/components/solidStore";
import type { View } from "@/components/header";
import { VIEW } from "@/constants/hookVariables";
import { DEFAULT_CHAIN_ID, isValidChainId } from "@/constants/chains";
import type { ActiveSite } from "@/utils/activeSite";
import { credentialOrigin } from "@/utils/credentialOrigin";
import { watchCurrentTab } from "@/utils/watchCurrentTab";
import { openVaultKeys, type VaultBackup } from "@/sync/vaultKeys";
import type { Keys } from "@/sync/browserSync";
import { modes, type Mode } from "./passkeyModes";

export function createNavigation() {
  const view = createField<View>(VIEW, "Current Page", "session");
  return { view: view.value, navigate: view.save };
}

export function createChainId() {
  const chain = createSelection<number, number>("chainId", DEFAULT_CHAIN_ID, id => isValidChainId(id) ? id : DEFAULT_CHAIN_ID);
  return () => chain.value() ?? DEFAULT_CHAIN_ID;
}

export function createPasskeyMode() {
  const field = createField<Mode>("passkeyMode", "automatic");
  const valid = () => Object.hasOwn(modes, field.value());
  return {
    mode: () => field.ready() && valid() ? field.value() : undefined,
    save: field.save,
    error: () => field.error() || !valid(),
  };
}

export function createTab(reconnect = false) {
  const [tab, setTab] = createSignal<ActiveSite>();
  onSettled(() => watchCurrentTab(reconnect, setTab, () =>
    setTab(previous => reconnect ? undefined : previous && {})));
  const origin = createMemo(() => credentialOrigin(tab()?.origin));
  const identity = createMemo(() => JSON.stringify([tab()?.id, origin()]));
  return { tab, origin, identity };
}

// Project the stored backup into working keys before publishing to the UI.
// A late import cannot replace keys from a more recent storage notification.
export function createVaultKeys() {
  const active = createSessionGuard();
  const saved = createSelection("jwk", null as VaultBackup | null,
    backup => backup && { result: openVaultKeys(backup, active).catch(() => null) });
  const [keys, setKeys] = createSignal<Keys | null>(null);
  const [failed, setFailed] = createSignal(false);
  createEffect(saved.value, opening => {
    setKeys(null);
    setFailed(opening === null);
    if (!opening) return;
    let current = true;
    void opening.result.then(result => {
      if (!current || !active()) return;
      setKeys(result);
      setFailed(!result);
    });
    return () => { current = false; };
  });
  return { keys, error: () => saved.error() || failed() };
}
