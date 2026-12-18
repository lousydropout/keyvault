import browser from "webextension-polyfill";
import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { checkMode, lifetime, summary, titles, type Check, type Report } from "../../../shared/backupHealth";
import { hostName } from "../../../shared/browserTransfer";
import { Button } from "@/components/ui/button";
import { SettingsGroup } from "@/components/SettingsGroup";
import { verificationSnapshot } from "@/github/storage";
import { verifyBackups } from "@/storage/backupHealth";
import type { Keys } from "@/sync/browserSync";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { nativeConnectionError } from "@/utils/nativeConnectionError";

const detail = {
  quick: "Read live indexes and reuse verified batches. Missing objects can go undetected.",
  deep: "Download and verify the full encrypted history at each location, including the numbered originals.",
  recovery: "Rebuild each history in memory from your exported files. This browser’s vault stays in place.",
};

export function VerifyBackups({ keys }: { keys: Keys }) {
  return <SettingsGroup title="Verify backups" icon={ClipboardCheck} detail="Read-only checks with the Linux CLI">
    <Verification keys={keys}/>
  </SettingsGroup>;
}

function Verification({ keys }: { keys: Keys }) {
  const [phase, setPhase] = useState<"idle" | "connecting" | "waiting" | "review" | "running">("idle");
  const [mode, setMode] = useState<Check>();
  const [id, setId] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Report>();
  const keyFile = useRef<HTMLInputElement>(null);
  const connections = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ close: () => void; run?: () => void }>();
  useLayoutEffect(() => () => attempt.current?.close(), []);

  async function connect() {
    if (attempt.current) return;
    const session = sessionId();
    const until = Date.now() + lifetime;
    let port: chrome.runtime.Port | undefined;
    const entry = { close, run: undefined as (() => void) | undefined };
    attempt.current = entry;
    const active = () => attempt.current === entry && sessionId() === session && !sessionExpired() && Date.now() < until;
    function revoked(change: { permissions?: readonly string[] }) {
      if (change.permissions?.includes("nativeMessaging")) finish("Helper permission removed.");
    }
    function close() {
      if (attempt.current !== entry) return;
      attempt.current = undefined;
      clearTimeout(timer);
      browser.permissions.onRemoved.removeListener(revoked);
      port?.disconnect();
    }
    function finish(text = "", report?: Report) {
      if (attempt.current !== entry) return;
      close();
      setMessage(text);
      setResult(report);
      setMode(undefined);
      setPhase("idle");
    }
    setResult(undefined);
    setMessage("");
    setPhase("connecting");
    const timer = setTimeout(() => finish("Verification expired. Start a new connection."), lifetime);
    try {
      if (!await chrome.permissions.request({ permissions: ["nativeMessaging"] }))
        return finish("Permission declined. Connect again to allow the local helper.");
      if (!active()) return finish("Unlock the vault again.");
      browser.permissions.onRemoved.addListener(revoked);
      const token = crypto.randomUUID().replaceAll("-", "");
      setId(token.slice(0, 12));
      port = chrome.runtime.connectNative(hostName);
      let listening = false;
      let requested = false;
      let completed: Report | undefined;
      port.onDisconnect.addListener(() => {
        const error = chrome.runtime.lastError?.message;
        if (completed && active()) finish("", completed);
        else finish(nativeConnectionError(error, "a verification report"));
      });
      port.onMessage.addListener(value => {
        if (!active()) return finish("Unlock the vault again.");
        if (value?.type === "listening" && !listening) {
          listening = true;
          setPhase("waiting");
          return;
        }
        if (value?.type === "sent" && completed) return finish("", completed);
        if (!listening || requested || value?.type !== "verify") return finish("Unexpected request. Update the helper.");
        requested = true;
        let next: Check;
        try { next = checkMode(value.mode); }
        catch { return finish("Unknown verification mode."); }
        setMode(next);
        setPhase("review");
        entry.run = async () => {
          if (!active()) return finish("Unlock the vault again.");
          const key = keyFile.current?.files?.[0], file = connections.current?.files?.[0];
          if (next === "recovery" && (!key || !file)) return setMessage("Select both exported files first.");
          entry.run = undefined;
          setMessage("");
          setPhase("running");
          try {
            const { snapshot, unchanged } = await verificationSnapshot();
            const verified = await verifyBackups(next, keys, snapshot, active,
              key && file ? { key, connections: file } : undefined);
            if (!active()) return finish("Verification stopped.");
            if (!await unchanged()) return finish("The vault changed. Verify again after sync.");
            if (!active()) return finish("Verification stopped.");
            port!.postMessage(verified);
            completed = verified;
          } catch {
            finish(next === "recovery"
              ? "Could not rehearse recovery. Check the vault key and export all current sync connections, then reconnect."
              : "Could not verify this vault. Finish syncing and reconnect.");
          }
        };
      });
      port.postMessage({ role: "verify", id: token, until });
    } catch { finish(nativeConnectionError()); }
  }

  return <>
    {phase === "idle" && <>
      <p className="hint">Run <code>bun run keyvault</code> on Linux and choose Verify backups. Update this browser’s helper once if it predates verification.</p>
      <Button className="w-full" onClick={connect}>Connect to CLI</Button>
    </>}
    {phase === "connecting" && <p role="status">Connecting to the helper…</p>}
    {(phase === "waiting" || phase === "review") && <p>Connection ID · <code>{id}</code></p>}
    {phase === "waiting" && <p className="hint">Select this ID in the CLI. Choose Refresh connections if it hasn’t appeared. Keep this panel open. The connection expires in ten minutes.</p>}
    {phase === "review" && mode && <>
      <h3>{titles[mode]}</h3>
      <p className="hint">{detail[mode]} Check the ID and mode in your terminal before continuing.</p>
      {mode === "recovery" && <>
        <label className="field">Vault key file<input type="file" className="w-full text-xs" accept=".json,application/json" ref={keyFile}/></label>
        <label className="field">Encrypted sync connections<input type="file" className="w-full text-xs" accept=".json,application/json" ref={connections}/></label>
      </>}
      <p className="hint">The terminal receives provider types, revision numbers, status and item counts only. Storage reads may incur charges. No repairs will run.</p>
      <Button className="w-full" onClick={() => attempt.current?.run?.()}>Run {titles[mode].toLowerCase()}</Button>
    </>}
    {phase === "running" && <p role="status">Checking remote history. Keep this panel unlocked.</p>}
    {phase !== "idle" && <Button variant="outline" className="w-full" onClick={() => {
      attempt.current?.close();
      setMessage("");
      setMode(undefined);
      setPhase("idle");
    }}>Cancel verification</Button>}
    {message && <p role="alert">{message}</p>}
    {result && <div role="status" className="space-y-1 text-sm">
      {summary(result).map((line, i) => <p key={i}>{line}</p>)}
      <p className="hint">See the terminal for counts. Backup numbers follow Sync → Additional backups.</p>
    </div>}
  </>;
}
