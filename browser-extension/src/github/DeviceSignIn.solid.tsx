/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";
import { Button, CopyButton } from "../components/controls.solid";
import { GitHubLink } from "./GitHubLink.solid";
import { authorize } from "./device";

type Props = {
  busy: boolean;
  connect: (getToken: (signal: AbortSignal) => Promise<string>) => Promise<void>;
};

export default function DeviceSignIn(props: Props) {
  const [code, setCode] = createSignal("");
  async function request() {
    const clientId = import.meta.env.VITE_GITHUB_CLIENT_ID;
    if (!clientId) return;
    try {
      await props.connect(signal => authorize(clientId, signal, setCode));
    } finally {
      setCode("");
    }
  }

  return <details class="space-y-2 hint">
    <summary class="text-action">Sign in with a GitHub device code</summary>
    <p>This requests access to all your private repositories. Use a fine-grained token above to limit access.</p>
    {!code() ? <Button variant="secondary" disabled={props.busy} onClick={request}>Get device code</Button> : <>
      <div class="row bg-background rounded-lg p-2"><code>{code()}</code><CopyButton label="Copy device code" value={code()} /></div>
      <GitHubLink page="device" />
      <p role="status">Waiting for GitHub approval…</p>
    </>}
  </details>;
}
