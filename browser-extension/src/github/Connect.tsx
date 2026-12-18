import { useEffect, useRef, useState } from "react";
import { ExternalLink, Github } from "lucide-react";
import { SecretInput } from "../components/SecretInput";
import { CopyButton } from "../components/CopyButton";
import { Button } from "../components/ui/button";
import { failure, github } from "./api";
import { authorize } from "./device";

type Account = { owner: string; token: string };
type Props = { setup?: boolean; onConnect: (account: Account) => Promise<void> | void };
const clientId = import.meta.env.VITE_GITHUB_CLIENT_ID;
const tokenPage = "https://github.com/settings/personal-access-tokens/new?";
export function Connect({ setup, onConnect }: Props) {
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  async function connect(device = false) {
    setBusy(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    const active = () => !controller.signal.aborted;
    try {
      const value = device ? await authorize(clientId, controller.signal, setCode) : token.trim();
      const owner = await github(value, active).account();
      if (active()) await onConnect({ owner, token: value });
    } catch (error) {
      if (active()) setError(failure(error));
    } finally {
      if (active()) { setBusy(false); setCode(""); }
    }
  }

  return <div className="space-y-3">
    <p className="hint">{setup
      ? "Use a one-day token with Administration read and write. Creating a repo may need access to all personal repositories. To avoid broad access, create the repo on GitHub. Keyvault discards this token after creation."
      : "Create a fine-grained token. Choose Only select repositories, select this repo and grant Contents read and write. Keyvault encrypts the token in this browser."}</p>
    <a className="text-action inline-flex gap-1 items-center" target="_blank" rel="noreferrer"
      href={tokenPage + (setup ? "name=Keyvault+setup&administration=write&expires_in=1" : "name=Keyvault+sync&contents=write")}>
      Create a token on GitHub <ExternalLink size={14} />
    </a>
    <SecretInput id="github-access" label={setup ? "One-time setup token" : "Repository token"}
      value={token} disabled={busy} onChange={e => setToken(e.target.value)} />
    <Button className="w-full" disabled={busy || !token.trim()} onClick={() => connect()}>
      <Github size={16} />{busy ? "Connecting…" : "Connect GitHub"}
    </Button>
    {clientId && <details className="space-y-2 hint">
      <summary className="text-action">Sign in with a GitHub device code</summary>
      <p>This requests access to all your private repositories. Use a fine-grained token above to limit access.</p>
      {!code ? <Button variant="secondary" disabled={busy} onClick={() => connect(true)}>Get device code</Button> : <>
        <div className="row bg-background rounded-lg p-2"><code>{code}</code><CopyButton label="Copy device code" value={code} /></div>
        <a className="text-action block" href="https://github.com/login/device" target="_blank" rel="noreferrer">Enter code on GitHub ↗</a>
        <p role="status">Waiting for GitHub approval…</p>
      </>}
    </details>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
