/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { isAddress } from "viem";
import { Button, CopyButton, Icon, inputClass, textareaClass } from "@/components/controls.solid";
import { mountSolid } from "@/components/mountSolid";
import { createOperation } from "@/components/solidActor";
import { createSessionGuard } from "@/components/solidStore";
import { getChainConfig } from "@/constants/chains";
import { localContacts, phonebook } from "@/utils/contacts";
import { protectedStore } from "@/sync/browserJournal";
import type { Cred } from "@/utils/credentials";
import { getPublicKey } from "@/utils/getPublicKey";
import { decryptMessage, encryptMessage, importPrivateKey, importPublicKey } from "@/utils/openpgp";
import { createPublicKey, readMessagePair, type Navigate } from "./messageKeys";

type Props = { chainId: number; navigate: Navigate };

export function EncryptDecrypt(props: Props) {
  const key = createPublicKey();
  const [encrypt, setEncrypt] = createSignal(true);
  return <main class="page">
    <h1>Secure messages</h1>
    {key.error() ? <p role="alert">Could not read your message keys.</p> :
      !key.ready() ? <p role="status">Loading message keys…</p> :
      !key.value() ? <section class="surface space-y-3">
        <Icon name="key" class="text-violet-300" size={24} />
        <h2>Set up a message key</h2>
        <p class="hint">Create an OpenPGP keypair to sign, encrypt and decrypt messages between wallet addresses.</p>
        <Button class="w-full" onClick={() => props.navigate("Generate Keypair")}>Generate keypair</Button>
      </section> : <>
        <div class="segments" role="group" aria-label="Message action">
          <button aria-pressed={encrypt() ? "true" : "false"} onClick={() => setEncrypt(true)}>Encrypt</button>
          <button aria-pressed={encrypt() ? "false" : "true"} onClick={() => setEncrypt(false)}>Decrypt</button>
        </div>
        <Show keyed when={key.value()}>{ownKey =>
          <Show keyed when={encrypt() ? "encrypt" : "decrypt"}>{mode =>
            <MessageForm encrypt={mode === "encrypt"} ownKey={ownKey} chainId={props.chainId}/>}
          </Show>}
        </Show>
      </>}
  </main>;
}

function MessageForm({ encrypt, ownKey, chainId }: { encrypt: boolean; ownKey: string; chainId: number }) {
  const config = getChainConfig(chainId);
  const [address, setAddress] = createSignal("");
  const [message, setMessage] = createSignal("");
  const [result, setResult] = createSignal("");
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const active = createSessionGuard();

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!active() || busy() || !message()) return;
    const wallet = address();
    if (!isAddress(wallet)) return setError("Enter a valid wallet address.");
    if (!begin()) return;
    setResult("");
    setError("");
    const store = protectedStore<Cred[]>(localContacts, []);
    try {
      const key = await getPublicKey(wallet, chainId);
      if (!active()) return;
      if (!key) return setError("No public key found for this address on " + config.name + ".");
      const publicKey = await importPublicKey(key);
      if (publicKey.isPrivate()) throw new Error();
      const pair = await readMessagePair(ownKey, active);
      const privateKey = await importPrivateKey(pair.privateKey);
      if (!active()) return;
      const fingerprint = publicKey.getFingerprint();
      const release = (output: string) => store.update(rows => {
        if (!active()) return;
        const matches = phonebook(rows).filter(c => c.row.address === fingerprint);
        if (matches.length > 1 || matches.some(c => c.trust !== "verified")) {
          setError("This key is not trusted. Open Contacts to review the fingerprint or check a previous signature.");
          return;
        }
        setResult(output);
      });
      if (encrypt) {
        await release(await encryptMessage({ message: message(), receviersPublicKey: publicKey, privateKey }));
      } else {
        const verified = await decryptMessage({ ciphertext: message(), sendersPublicKey: publicKey, privateKey });
        if (!verified.isValid) return setError("Could not verify the sender’s signature.");
        await release(verified.plaintext);
      }
    } catch { if (active()) setError("Could not process this message. Check the address, network and message."); }
    finally { done(); }
  }

  return <form class="space-y-4" onSubmit={submit} onInput={() => { setError(""); setResult(""); }}>
    <label class="field">{encrypt ? "Recipient’s address" : "Sender’s address"} on {config.name}
      <input class={inputClass} disabled={busy()} required value={address()} placeholder="0x…" onInput={e => setAddress(e.currentTarget.value.trim())} />
    </label>
    <label class="field">{encrypt ? "Message to encrypt" : "Message to decrypt"}
      <textarea disabled={busy()} required spellcheck={false} class={textareaClass} rows={5} autocomplete="off"
        value={message()} onInput={e => setMessage(e.currentTarget.value)} />
    </label>
    <Button type="submit" disabled={busy() || !address() || !message()} class="w-full">
      {busy() ? "Working…" : encrypt ? "Encrypt" : "Decrypt"}
    </Button>
    {error() && <p role="alert">{error()}</p>}
    {result() && <div class="surface">
      <div class="row"><h2>{encrypt ? "Encrypted message" : "Signature matches wallet key"}</h2>
        <CopyButton label="Copy message" value={result()} /></div>
      <p class="whitespace-pre-wrap mt-2">{result()}</p>
    </div>}
  </form>;
}

export const mountMessages = mountSolid<Props>(props => <EncryptDecrypt {...props()}/>);
