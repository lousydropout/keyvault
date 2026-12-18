import { CopyButton } from "@/components/CopyButton";
import { Input } from "@/components/ui/input";
import { displayFingerprint, labelValid } from "@/utils/contacts";
import { importPublicKey } from "@/utils/openpgp";
import { ExternalLink, KeySquare } from "lucide-react";
import { useEffect, useState } from "react";
import { Hex } from "viem";
import { Button } from "@/components/ui/button";
import { View } from "@/components/header";
import { KEYPAIRS, PENDING_CREDS, PUBKEY, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal, useStoreWriter } from "@/hooks/useBrowserStore";
import { createKeypairCred, Cred, KeypairCred } from "@/utils/credentials";
import { getPublicKey } from "@/utils/getPublicKey";
import { genKey } from "@/utils/openpgp";
import { useChainInfo } from "./chain";

export function GenerateKeypair({ github = false }: { github?: boolean }) {
  const { chainId, chainConfig } = useChainInfo();
  const setPending = useStoreWriter<Cred[]>(PENDING_CREDS, []);
  const [pairs, setPairs, loaded, failure] = useBrowserStoreLocal<KeypairCred[]>(KEYPAIRS, []);
  const [wallet] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [, setView] = useBrowserStore<View>(VIEW, "Generate Keypair");
  const [alias, setAlias] = useState("Keyvault");
  const [publicInfo, setPublicInfo] = useState<{ fingerprint: string; armor: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState("");
  const [tabId, setTabId] = useState<number>();
  const [sent, setSent] = useState(false);
  const pair = pairs[pairs.length - 1];
  useEffect(() => {
    setPublicInfo(undefined);
    if (!pair) return;
    let active = true;
    void importPublicKey(pair.publicKey).then(key => {
      if (active && !key.isPrivate()) setPublicInfo({ fingerprint: key.getFingerprint(), armor: key.toPublic().armor() });
    }).catch(() => { if (active) setError("Could not read the public key."); });
    return () => { active = false; };
  }, [pair]);
  const matches = pair && published === pair.publicKey;
  const url = new URL("/updatePublicKey", chainConfig.dappUrl);

  useEffect(() => {
    if (github || !wallet || !pair || matches) return;
    let active = true;
    function check() {
      void getPublicKey(wallet as Hex, chainId).then(key => {
        if (active) setPublished(key);
      }).catch(() => { if (active) setError("Could not check the public key on this chain."); });
    }
    check();
    const timer = sent ? setInterval(check, 10000) : undefined;
    return () => { active = false; clearInterval(timer); };
  }, [wallet, chainId, pair, sent, matches, github]);

  async function generate() {
    if (busy || pair || !labelValid(alias)) return;
    setBusy(true);
    setError("");
    try {
      const next = await createKeypairCred(await genKey(alias.trim()));
      await setPending(prev => {
        if (prev.some(row => row.type === 1)) throw new Error("Message key already exists");
        return [...prev, next];
      });
      await setPairs(prev => prev.some(key => key.id === next.id) ? prev : [...prev, next]);
    } catch { setError("Could not save a keypair. Reopen the vault to check your keys."); }
    finally { setBusy(false); }
  }
  async function open() {
    setError("");
    try { setTabId((await chrome.tabs.create({ url: url.href })).id); }
    catch { setError("Could not open the wallet page."); }
  }
  async function share() {
    if (!wallet || !pair || tabId === undefined) return;
    setError("");
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        type: "FROM_EXTENSION", action: "sharePublicKey", origin: url.origin,
        data: { pubkey: pair.publicKey, address: wallet, chainId },
      }, { frameId: 0 });
      if (!response?.delivered) throw new Error();
      setSent(true);
    } catch { setError("Open the wallet page and wait for it to load before sending."); }
  }

  return <main className="page">
    <h1>Message keypair</h1>
    <section className="surface space-y-3">
      <KeySquare size={24} className="text-violet-300" />
      <h2>{pair ? "OpenPGP keypair saved" : "Create an OpenPGP keypair"}</h2>
      <p className="hint">Share your public key with contacts. Your private key is encrypted with your vault and included in vault sync. The login export omits message keys.</p>
      {failure ? <p role="alert">Could not read stored keys.</p> :
        !loaded ? <p role="status">Loading keypair…</p> :
        !pair ? <>
          <label className="field">Public alias<Input value={alias} maxLength={100} onChange={e => setAlias(e.target.value)} /></label>
          <p className="hint">Anyone who receives this key can see the alias.</p>
          <Button className="w-full" onClick={generate} disabled={busy || !labelValid(alias)}>{busy ? "Generating…" : "Generate keypair"}</Button>
        </> : <>
          {publicInfo && <>
            <p className="hint">Your fingerprint</p>
            <code className="block text-sm">{displayFingerprint(publicInfo.fingerprint)}</code>
            <CopyButton value={publicInfo.armor} label="Copy public key" text="Copy public key" />
            <details><summary className="text-action">View public key</summary>
              <pre className="text-xs whitespace-pre-wrap break-all mt-2">{publicInfo.armor}</pre>
            </details>
          </>}
          <Button className="w-full" onClick={() => setView("Contacts")}>Open contacts</Button>
          {!github && <Button variant="outline" className="w-full" onClick={() => setView("Encrypt message")}>Open secure messages</Button>}
        </>}
    </section>
    {!github && pair && wallet && <section className="surface space-y-3">
      <h2>Public key on {chainConfig.name}</h2>
      {matches ? <p className="text-emerald-300">Published and verified</p> : <>
        <p className="hint">Open the wallet page, send your public key and review the transaction in your wallet.</p>
        <Button variant="secondary" className="w-full" onClick={open}><ExternalLink size={15} />Open wallet page</Button>
        <Button className="w-full" disabled={tabId === undefined} onClick={share}>Send public key</Button>
        {sent && <p role="status">Waiting for chain confirmation…</p>}
      </>}
    </section>}
    {error && <p role="alert">{error}</p>}
    <p className="hint">For website sign-in, choose a passkey on the website. Manage passkey prompts in Settings → Passkeys.</p>
  </main>;
}
