import { useOperation } from "../hooks/useOperation";
import { useEffect, useRef, useState } from "react";
import { Github } from "lucide-react";
import { SecretInput } from "../components/SecretInput";
import { CopyButton } from "../components/CopyButton";
import { Button } from "../components/ui/button";
import { failure, github } from "./api";
import { GitHubLink, GitHubTokenGuide } from "./GitHubLink";
import { authorize } from "./device";

type Account = { owner: string; token: string };
type Props = { setup?: boolean; name?: string; onConnect: (account: Account) => Promise<void> | void };
const clientId = import.meta.env.VITE_GITHUB_CLIENT_ID ?? "";
export function Connect({ setup, name, onConnect }: Props) {
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const { busy, begin, done } = useOperation();
  const [error, setError] = useState("");
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  async function connect(device = false) {
    if (!begin()) return;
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
      if (active()) { done(); setCode(""); }
    }
  }

  return <div className="space-y-3">
    {setup ? <p className="hint">
      Use an existing short-lived token with <strong>Repository creation</strong> write access only.
      It can create repositories on your account before you can select one. Keyvault discards it after creation.
      If you don’t have one, go back and create the repo on GitHub.
    </p> : <GitHubTokenGuide name={name} />}
    <p className="hint">Keyvault sends this token to GitHub to verify your account. {setup ? "Use a separate token for sync." : "It encrypts your saved token in this browser."}</p>
    <SecretInput id="github-access" label={setup ? "One-time setup token" : "Repository token"}
      value={token} disabled={busy} onChange={e => setToken(e.target.value)} />
    <Button className="w-full" disabled={busy || !token.trim()} onClick={() => connect()}>
      <Github size={16} />{busy ? "Connecting…" : "Connect GitHub"}
    </Button>
    {!setup && clientId && <details className="space-y-2 hint">
      <summary className="text-action">Sign in with a GitHub device code</summary>
      <p>This requests access to all your private repositories. Use a fine-grained token above to limit access.</p>
      {!code ? <Button variant="secondary" disabled={busy} onClick={() => connect(true)}>Get device code</Button> : <>
        <div className="row bg-background rounded-lg p-2"><code>{code}</code><CopyButton label="Copy device code" value={code} /></div>
        <GitHubLink page="device" />
        <p role="status">Waiting for GitHub approval…</p>
      </>}
    </details>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
