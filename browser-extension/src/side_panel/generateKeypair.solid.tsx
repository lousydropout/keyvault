/** @jsxImportSource @solidjs/web */
import { createEffect, createSignal, Show } from "solid-js";
import { createActor } from "xstate";
import type { Hex } from "viem";
import { Button, CopyButton, Icon, inputClass } from "@/components/controls.solid";
import { mountSolid } from "@/components/mountSolid";
import { createOperation, createWorkflow } from "@/components/solidActor";
import { createSessionGuard } from "@/components/solidStore";
import { getChainConfig } from "@/constants/chains";
import { KEYPAIRS, PENDING_CREDS } from "@/constants/hookVariables";
import { publicationMachine } from "@/machines/wallet.machine";
import { protectedStore } from "@/sync/browserJournal";
import { displayFingerprint, labelValid } from "@/utils/contacts";
import { createKeypairCred, type Cred, type KeypairCred } from "@/utils/credentials";
import { getPublicKey } from "@/utils/getPublicKey";
import { genKey, importPublicKey } from "@/utils/openpgp";
import { createPublicKey, type Navigate } from "./messageKeys";

type PublicInfo = { source: string; fingerprint: string; armor: string };
type Props = { github: boolean; chainId: number; wallet: string; navigate: Navigate };

export function GenerateKeypair(props: Props) {
  const key = createPublicKey();
  const [alias, setAlias] = createSignal("Keyvault");
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const active = createSessionGuard();

  const [info, setInfo] = createSignal<PublicInfo>();
  createEffect(key.value, text => {
    setInfo(undefined);
    setError("");
    if (!text) return;
    let cancelled = false;
    void importPublicKey(text).then(key => {
      if (key.isPrivate()) throw new Error();
      if (!cancelled && active()) setInfo({ source: text, fingerprint: key.getFingerprint(), armor: key.toPublic().armor() });
    }).catch(() => { if (!cancelled && active()) setError("Could not read the public key."); });
    return () => { cancelled = true; };
  });
  const current = () => info()?.source === key.value() ? info() : undefined;

  async function generate() {
    const name = alias().trim();
    if (!active() || key.value() || !labelValid(name) || !begin()) return;
    setError("");
    try {
      const pairs = protectedStore<KeypairCred[]>(KEYPAIRS, []);
      const pending = protectedStore<Cred[]>(PENDING_CREDS, []);
      const next = await createKeypairCred(await genKey(name));
      await pending.update(rows => {
        if (!active() || rows.some(row => row.type === 1)) throw new Error("Message key unavailable");
        rows.push(next);
      });
      // Complete the local projection once the journal write succeeds.
      await pairs.update(rows => {
        if (!rows.some(key => key.id === next.id)) rows.push(next);
      });
    } catch { if (active()) setError("Could not save a keypair. Reopen the vault to check your keys."); }
    finally { done(); }
  }

  return <main class="page">
    <h1>Message keypair</h1>
    <section class="surface space-y-3">
      <Icon name="key" size={24} class="text-violet-300" />
      <h2>{key.value() ? "OpenPGP keypair saved" : "Create an OpenPGP keypair"}</h2>
      <p class="hint">Share your public key with contacts. Your private key is encrypted with your vault and included in vault sync. The login export omits message keys.</p>
      {key.error() ? <p role="alert">Could not read stored keys.</p> :
        !key.ready() ? <p role="status">Loading keypair…</p> :
        !key.value() ? <>
          <label class="field">Public alias<input class={inputClass} value={alias()} maxlength={100}
            disabled={busy()} onInput={e => setAlias(e.currentTarget.value)} /></label>
          <p class="hint">Anyone who receives this key can see the alias.</p>
          <Button class="w-full" onClick={generate} disabled={busy() || !labelValid(alias())}>{busy() ? "Generating…" : "Generate keypair"}</Button>
        </> : <>
          <Show keyed when={current()}>{item => <>
            <p class="hint">Your fingerprint</p>
            <code class="block text-sm">{displayFingerprint(item.fingerprint)}</code>
            <CopyButton value={item.armor} label="Copy public key" text="Copy public key" />
            <details><summary class="text-action">View public key</summary>
              <pre class="text-xs whitespace-pre-wrap break-all mt-2">{item.armor}</pre>
            </details>
          </>}</Show>
          <Button class="w-full" onClick={() => props.navigate("Contacts")}>Open contacts</Button>
          {!props.github && <Button variant="outline" class="w-full" onClick={() => props.navigate("Encrypt message")}>Open secure messages</Button>}
        </>}
    </section>
    <Show keyed when={!props.github && current()}>{item =>
      <Show keyed when={props.chainId}>{chainId =>
        <Show keyed when={props.wallet}>{wallet =>
          <Publish wallet={wallet as Hex} chainId={chainId} info={item}/>}
        </Show>}
      </Show>}
    </Show>
    {error() && <p role="alert">{error()}</p>}
    <p class="hint">For website sign-in, choose a passkey on the website. Manage passkey prompts in Settings → Passkeys.</p>
  </main>;
}

function Publish({ chainId, wallet, info }: { chainId: number; wallet: Hex; info: PublicInfo }) {
  const config = getChainConfig(chainId);
  const url = new URL("/updatePublicKey", config.dappUrl);
  const { state, transition } = createWorkflow(createActor(publicationMachine));
  const active = createSessionGuard();
  const [matches, setMatches] = createSignal(false);
  const [error, setError] = createSignal("");
  let tabId: number | undefined;
  const sent = () => state().matches("waiting");
  createEffect(() => matches() ? "done" : sent() ? "poll" : "once", mode => {
    if (mode === "done") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (!active() || cancelled) return;
      try {
        const value = await getPublicKey(wallet, chainId);
        if (!active() || cancelled) return;
        if (value === info.source || value === info.armor) { setMatches(true); setError(""); return; }
      } catch {
        if (!active() || cancelled) return;
        setError("Could not check the public key on this chain.");
      }
      if (mode === "poll") timer = setTimeout(check, 10000);
    }
    void check();
    return () => { cancelled = true; clearTimeout(timer); };
  });

  async function open() {
    if (!active() || !transition({ type: "OPEN" })) return;
    setError("");
    try {
      const tab = await chrome.tabs.create({ url: url.href });
      if (tab.id === undefined) throw Error();
      if (active() && transition({ type: "OPENED" })) tabId = tab.id;
    } catch {
      if (active() && transition({ type: "FAILED" })) setError("Could not open the wallet page.");
    }
  }
  async function share() {
    if (!active() || tabId === undefined || !transition({ type: "SEND" })) return;
    setError("");
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        type: "FROM_EXTENSION", action: "sharePublicKey", origin: url.origin,
        data: { pubkey: info.armor, address: wallet, chainId },
      }, { frameId: 0 });
      if (!response?.delivered) throw new Error();
      if (active()) transition({ type: "SENT" });
    } catch {
      if (active() && transition({ type: "FAILED" })) setError("Open the wallet page and wait for it to load before sending.");
    }
  }

  return <section class="surface space-y-3">
    <h2>Public key on {config.name}</h2>
    {matches() ? <p class="text-emerald-300">Published and verified</p> : <>
      <p class="hint">Open the wallet page, send your public key and review the transaction in your wallet.</p>
      <Button variant="secondary" class="w-full" disabled={!state().can({ type: "OPEN" })} onClick={open}><Icon name="external" size={15} />Open wallet page</Button>
      <Button class="w-full" disabled={!state().can({ type: "SEND" })} onClick={share}>Send public key</Button>
      {sent() && <p role="status">Waiting for chain confirmation…</p>}
    </>}
    {error() && <p role="alert">{error()}</p>}
  </section>;
}

export const mountKeypair = mountSolid<Props>(props => <GenerateKeypair {...props()}/>);
