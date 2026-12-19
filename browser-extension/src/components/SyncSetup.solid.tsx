/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { approve } from "../../../shared/signing";
import { policyFor, type Connection, type Keys } from "../sync/browserSync";
import { journalField } from "../sync/browserJournal";
import { httpCache } from "../sync/httpCache";
import type { Journal } from "../sync/protocol";
import { download } from "../utils/utility";
import { Button, CopyButton, Icon, inputClass } from "./controls.solid";
import { createOperation } from "./solidActor";
import { createSelection, createSessionGuard } from "./solidStore";

const localAllowed = import.meta.env.MODE !== "chrome";
const testEndpoint = localAllowed ? "http://127.0.0.1:8787/sync" : "";

type Props = {
  keys: Keys;
  wallet: string;
  save: (connection: Connection) => Promise<void>;
  cancel: () => void;
};

function Step(props: { number: number; title: string; children: JSX.Element }) {
  return <li class="space-y-2">
    <h3 class="flex items-center gap-2 text-sm font-semibold">
      <span class="grid place-items-center bg-accent text-violet-200 rounded-full w-5 h-5 text-xs">{props.number}</span>
      {props.title}
    </h3>
    {props.children}
  </li>;
}

// A previously used journal remains bound even while sync is turned off.
// Keep only the destination in the form, never the entire edit history.
function destination(journal: Journal | null) {
  if (!journal?.mirror || !(journal.cursor || journal.copied?.length)) return null;
  const target = JSON.parse(journal.mirror);
  if (!Array.isArray(target) || target.length !== 3 || !target.every(value => typeof value === "string"))
    throw new Error("Invalid destination");
  return { endpoint: target[0] as string, wallet: target[1] as string };
}

export function SyncSetup(props: Props) {
  const active = createSessionGuard();
  const server = createSelection(journalField, null as Journal | null, destination);
  const linked = server.value;
  const [custom, setCustom] = createSignal(!localAllowed);
  const [address, setAddress] = createSignal("");
  const [error, setError] = createSignal("");
  const { busy: checking, begin, done } = createOperation();
  const endpoint = createMemo(() => linked()?.endpoint ?? (custom() ? address().trim() : testEndpoint));
  const mismatch = () => !!linked() && linked()?.wallet !== props.wallet.toLowerCase();
  const localTest = () => !linked() && !custom();

  async function exportPolicy() {
    setError("");
    try {
      const signed = await approve(props.keys.signing, policyFor(props.keys));
      if (active()) download({ origin: location.origin, signed }, "keyvault-cache-policy.json");
    } catch { setError("Could not create the server setup file. Reopen the vault and try again."); }
  }

  async function connect() {
    const target = endpoint();
    if (!active() || !server.ready() || mismatch() || !target || !begin()) return;
    const { keys, wallet } = props;
    setError("");
    try {
      let url, cache;
      try {
        url = new URL(target);
        cache = httpCache(url.href, policyFor(keys), keys.signing);
      } catch {
        setError("Use an HTTPS address with the path /sync. Remove any tokens or query parameters.");
        return;
      }
      // A missing server or wrong policy must leave automatic uploads off.
      try { await cache.read(keys.scope, null); }
      catch {
        setError(localTest()
          ? "Still off. Check that the test server is running with this vault’s setup file, then try again."
          : "Still off. Check the server URL and confirm the server accepts this vault’s setup file.");
        return;
      }
      if (!active() || !server.ready() || endpoint() !== target || mismatch()
        || props.wallet !== wallet || props.keys !== keys) return;
      await props.save({ endpoint: url.href, wallet: wallet.toLowerCase(), vault: keys.scope.vault });
    } catch { setError("Could not save the connection. Check browser storage and try again."); }
    finally { if (active()) done(); }
  }

  const policyButton = () => <Button variant="secondary" size="sm" class="w-full" disabled={checking()}
    onClick={exportPolicy}><Icon name="download" size={15} />Download setup file</Button>;

  return <Show when={server.ready()} fallback={server.error() ?
    <p role="alert">Could not read the saved sync destination. Reopen the vault to retry.</p> :
    <p role="status" class="hint">Checking saved settings…</p>}>
    <div class="space-y-3">
      {linked() ? <>
        <p class="hint">This vault already exchanged edits with the server below. Reconnect to the same address to resume.</p>
        <code class="block bg-background rounded-lg p-2 text-xs break-all">{endpoint()}</code>
        {mismatch() && <p role="alert">Switch back to the original wallet to reconnect.</p>}
        {policyButton()}
      </> : <>
        {localAllowed && <div class="segments" role="group" aria-label="Sync setup">
          <button disabled={checking()} aria-pressed={custom() ? "false" : "true"} onClick={() => { setCustom(false); setError(""); }}>Local test</button>
          <button disabled={checking()} aria-pressed={custom() ? "true" : "false"} onClick={() => { setCustom(true); setError(""); }}>Existing server</button>
        </div>}
        {localAllowed && localTest() ? <>
          <p class="hint">Test on this computer in a separate browser profile. Use a new vault and fake logins. The test server uses local SQLite.</p>
          <ol class="space-y-4">
            <Step number={1} title="Get the public setup file">
              <p class="hint">Save keyvault-cache-policy.json in Downloads. It identifies the vault and extension without sharing your passwords.</p>
              {policyButton()}
            </Step>
            <Step number={2} title="Start the local server">
              <p class="hint">Run this in the Keyvault project folder. Leave the terminal open.</p>
              <div class="row bg-background rounded-lg p-1 pl-3">
                <code class="text-violet-200 text-[13px]">bun run sync:local</code>
                <CopyButton value="bun run sync:local" label="Copy server command" />
              </div>
            </Step>
            <Step number={3} title="Connect this test vault">
              <p class="hint">When the terminal says “Listening”, enable sync here. Add a fake login and look for “Encrypted edit stored” in the terminal.</p>
              <code class="block text-xs text-violet-200">{testEndpoint}</code>
            </Step>
          </ol>
        </> : <>
          <p class="hint">Ask your Keyvault server operator for the /sync URL. They may use Turso for storage. Only the operator needs database credentials.</p>
          <label class="field">Sync server URL
            <input type="url" spellcheck={false} autocomplete="off" placeholder="https://example.com/sync"
              class={inputClass + " bg-background"} disabled={checking()} value={address()}
              onInput={event => { setAddress(event.currentTarget.value); setError(""); }} />
          </label>
          <p class="hint">Never paste a database token or GitHub URL here.</p>
          <details class="hint space-y-2">
            <summary class="text-action">Setting up the server yourself?</summary>
            <p>Use this signed public file to authorize this vault and extension. Keep the private vault backup separate.</p>
            {policyButton()}
          </details>
        </>}
      </>}
      <p class="hint border-t pt-3">Enabling sends encrypted pending edits while unlocked. The server sees timing and sizes. After the first transfer, this profile must reuse the same URL.</p>
      {error() && <p role="alert">{error()}</p>}
      <div class="flex gap-2">
        <Button variant="outline" disabled={checking()} onClick={() => props.cancel()}>Cancel</Button>
        <Button class="flex-1" disabled={checking() || mismatch() || !endpoint()} onClick={connect}>
          {checking() ? "Checking server…" : "Enable sync"}
        </Button>
      </div>
    </div>
  </Show>;
}
