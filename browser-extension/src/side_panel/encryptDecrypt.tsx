import { useOperation } from "../hooks/useOperation";
import { FormEvent, useState } from "react";
import { isAddress } from "viem";
import { KeySquare } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { View } from "@/components/header";
import { KEYPAIRS, VIEW } from "@/constants/hookVariables";
import { useBrowserStore, useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { localContacts, phonebook } from "@/utils/contacts";
import { protectedStore } from "@/sync/browserJournal";
import { Cred, KeypairCred } from "@/utils/credentials";
import { getPublicKey } from "@/utils/getPublicKey";
import { decryptMessage, encryptMessage, importPrivateKey, importPublicKey } from "@/utils/openpgp";
import { useChainInfo } from "./chain";

export function EncryptDecrypt() {
  const [keys, , loaded, error] = useBrowserStoreLocal<KeypairCred[]>(KEYPAIRS, []);
  const [, setView] = useBrowserStore<View>(VIEW, "Encrypt message");
  const [encrypt, setEncrypt] = useState(true);
  const pair = keys[keys.length - 1];
  return <main className="page">
    <h1>Secure messages</h1>
    {error ? <p role="alert">Could not read your message keys.</p> :
      !loaded ? <p role="status">Loading message keys…</p> :
      !pair ? <section className="surface space-y-3">
        <KeySquare className="text-violet-300" size={24} />
        <h2>Set up a message key</h2>
        <p className="hint">Create an OpenPGP keypair to sign, encrypt and decrypt messages between wallet addresses.</p>
        <Button className="w-full" onClick={() => setView("Generate Keypair")}>Generate keypair</Button>
      </section> : <>
        <div className="segments" role="group" aria-label="Message action">
          <button aria-pressed={encrypt} onClick={() => setEncrypt(true)}>Encrypt</button>
          <button aria-pressed={!encrypt} onClick={() => setEncrypt(false)}>Decrypt</button>
        </div>
        <MessageForm key={String(encrypt) + pair.id} encrypt={encrypt} pair={pair} />
      </>}
  </main>;
}

function MessageForm({ encrypt, pair }: { encrypt: boolean; pair: KeypairCred }) {
  const { chainId, chainConfig } = useChainInfo();
  const [address, setAddress] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState("");
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !message) return;
    if (!isAddress(address)) return setError("Enter a valid wallet address.");
    if (!begin()) return;
    setResult("");
    setError("");
    const store = protectedStore<Cred[]>(localContacts, []);
    try {
      const key = await getPublicKey(address, chainId);
      if (!key) return setError("No public key found for this address on " + chainConfig.name + ".");
      const publicKey = await importPublicKey(key);
      if (publicKey.isPrivate()) throw new Error();
      const privateKey = await importPrivateKey(pair.privateKey);
      const fingerprint = publicKey.getFingerprint();
      const release = (output: string) => store.update(rows => {
        const matches = phonebook(rows).filter(c => c.row.address === fingerprint);
        if (matches.length > 1 || matches.some(c => c.trust !== "verified")) {
          setError("This key is not trusted. Open Contacts to review the fingerprint or check a previous signature.");
          return;
        }
        setResult(output);
      });
      if (encrypt) {
        await release(await encryptMessage({ message, receviersPublicKey: publicKey, privateKey }));
      } else {
        const verified = await decryptMessage({ ciphertext: message, sendersPublicKey: publicKey, privateKey });
        if (!verified.isValid) return setError("Could not verify the sender’s signature.");
        await release(verified.plaintext);
      }
    } catch { setError("Could not process this message. Check the address, network and message."); }
    finally { done(); }
  }

  return <form className="space-y-4" onSubmit={submit} onChange={() => { setError(""); setResult(""); }}>
    <label className="field">{encrypt ? "Recipient’s address" : "Sender’s address"} on {chainConfig.name}
      <Input disabled={busy} required value={address} placeholder="0x…" onChange={e => setAddress(e.target.value.trim())} />
    </label>
    <label className="field">{encrypt ? "Message to encrypt" : "Message to decrypt"}
      <Textarea disabled={busy} required spellCheck={false} className="bg-card rounded-lg" rows={5}
        value={message} onChange={e => setMessage(e.target.value)} />
    </label>
    <Button type="submit" disabled={busy || !address || !message} className="w-full">
      {busy ? "Working…" : encrypt ? "Encrypt" : "Decrypt"}
    </Button>
    {error && <p role="alert">{error}</p>}
    {result && <div className="surface">
      <div className="row"><h2>{encrypt ? "Encrypted message" : "Signature matches wallet key"}</h2>
        <CopyButton label="Copy message" value={result} /></div>
      <p className="whitespace-pre-wrap mt-2">{result}</p>
    </div>}
  </form>;
}
