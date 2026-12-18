import { useOperation } from "../hooks/useOperation";
import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { approve } from "../../../shared/signing";
import { useBrowserStoreLocal } from "../hooks/useBrowserStore";
import { policyFor, type Connection, type Keys } from "../sync/browserSync";
import { httpCache } from "../sync/httpCache";
import type { Journal } from "../sync/protocol";
import { CopyButton } from "./CopyButton";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const localAllowed = import.meta.env.MODE !== "chrome";
const testEndpoint = localAllowed ? "http://127.0.0.1:8787/sync" : "";

type Props = {
  keys: Keys;
  wallet: string;
  save: (connection: Connection) => Promise<void>;
  cancel: () => void;
};

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return <li className="space-y-2">
    <h3 className="flex items-center gap-2 text-sm font-semibold">
      <span className="grid place-items-center bg-accent text-violet-200 rounded-full w-5 h-5 text-xs">{number}</span>
      {title}
    </h3>
    {children}
  </li>;
}

export function SyncSetup({ keys, wallet, save, cancel }: Props) {
  const [journal, , loaded, readError] = useBrowserStoreLocal<Journal | null>("syncJournalV1", null);
  const [custom, setCustom] = useState(!localAllowed);
  const [address, setAddress] = useState("");
  const { busy: checking, begin, done } = useOperation();
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  // The journal retains its destination even after automatic checks are turned off.
  let linked: [string, string, string] | null = null;
  if (journal?.mirror && (journal.cursor || journal.copied?.length)) {
    try {
      const target = JSON.parse(journal.mirror);
      if (!Array.isArray(target) || target.length !== 3 || !target.every(value => typeof value === "string"))
        throw new Error("Invalid destination");
      linked = [target[0], target[1], target[2]];
    } catch {
      return <p role="alert">Cannot read this vault’s previous sync server. Sync remains off.</p>;
    }
  }
  const endpoint = linked?.[0] ?? (custom ? address.trim() : testEndpoint);
  const localTest = !linked && !custom;

  async function exportPolicy() {
    setError("");
    try {
      const signed = await approve(keys.signing, policyFor(keys));
      if (!active.current) return;
      const file = new Blob([JSON.stringify({ origin: location.origin, signed })], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "keyvault-cache-policy.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError("Could not create the server setup file. Reopen the vault and try again."); }
  }

  async function connect() {
    if (checking || !endpoint) return;
    setError("");
    if (!begin()) return;
    try {
      let url, cache;
      try {
        url = new URL(endpoint);
        cache = httpCache(url.href, policyFor(keys), keys.signing);
      } catch {
        setError("Use an HTTPS address with the path /sync. Remove any tokens or query parameters.");
        return;
      }
      // A missing server or wrong policy must leave automatic uploads off.
      try { await cache.read(keys.scope, null); }
      catch {
        setError(localTest
          ? "Still off. Check that the test server is running with this vault’s setup file, then try again."
          : "Still off. Check the server URL and confirm the server accepts this vault’s setup file.");
        return;
      }
      if (!active.current) return;
      await save({ endpoint: url.href, wallet: wallet.toLowerCase(), vault: keys.scope.vault });
    } catch { setError("Could not save the connection. Check browser storage and try again."); }
    finally { if (active.current) done(); }
  }

  if (readError) return <p role="alert">Could not read the saved sync destination. Reopen the vault to retry.</p>;
  if (!loaded) return <p role="status" className="hint">Checking saved settings…</p>;

  const download = <Button variant="secondary" size="sm" className="w-full" disabled={checking}
    onClick={exportPolicy}><Download size={15} />Download setup file</Button>;
  const mismatch = linked && linked[1] !== wallet.toLowerCase();
  return <div className="space-y-3">
    {linked ? <>
      <p className="hint">This vault already exchanged edits with the server below. Reconnect to the same address to resume.</p>
      <code className="block bg-background rounded-lg p-2 text-xs break-all">{endpoint}</code>
      {mismatch && <p role="alert">Switch back to the original wallet to reconnect.</p>}
      {download}
    </> : <>
      {localAllowed && <div className="segments" role="group" aria-label="Sync setup">
        <button disabled={checking} aria-pressed={!custom} onClick={() => { setCustom(false); setError(""); }}>Local test</button>
        <button disabled={checking} aria-pressed={custom} onClick={() => { setCustom(true); setError(""); }}>Existing server</button>
      </div>}
      {localAllowed && localTest ? <>
        <p className="hint">Test on this computer in a separate browser profile. Use a new vault and fake logins. The test server uses local SQLite.</p>
        <ol className="space-y-4">
          <Step number={1} title="Get the public setup file">
            <p className="hint">Save keyvault-cache-policy.json in Downloads. It identifies the vault and extension without sharing your passwords.</p>
            {download}
          </Step>
          <Step number={2} title="Start the local server">
            <p className="hint">Run this in the Keyvault project folder. Leave the terminal open.</p>
            <div className="row bg-background rounded-lg p-1 pl-3">
              <code className="text-violet-200 text-[13px]">bun run sync:local</code>
              <CopyButton value="bun run sync:local" label="Copy server command" />
            </div>
          </Step>
          <Step number={3} title="Connect this test vault">
            <p className="hint">When the terminal says “Listening”, enable sync here. Add a fake login and look for “Encrypted edit stored” in the terminal.</p>
            <code className="block text-xs text-violet-200">{testEndpoint}</code>
          </Step>
        </ol>
      </> : <>
        <p className="hint">Ask your Keyvault server operator for the /sync URL. They may use Turso for storage. Only the operator needs database credentials.</p>
        <label className="field">Sync server URL
          <Input type="url" spellCheck={false} autoComplete="off" placeholder="https://example.com/sync"
            className="bg-background" disabled={checking} value={address}
            onChange={event => { setAddress(event.target.value); setError(""); }} />
        </label>
        <p className="hint">Never paste a database token or GitHub URL here.</p>
        <details className="hint space-y-2">
          <summary className="text-action">Setting up the server yourself?</summary>
          <p>Use this signed public file to authorize this vault and extension. Keep the private vault backup separate.</p>
          {download}
        </details>
      </>}
    </>}
    <p className="hint border-t pt-3">Enabling sends encrypted pending edits while unlocked. The server sees timing and sizes. After the first transfer, this profile must reuse the same URL.</p>
    {error && <p role="alert">{error}</p>}
    <div className="flex gap-2">
      <Button variant="outline" disabled={checking} onClick={cancel}>Cancel</Button>
      <Button className="flex-1" disabled={checking || !!mismatch || !endpoint} onClick={connect}>
        {checking ? "Checking server…" : "Enable sync"}
      </Button>
    </div>
  </div>;
}
