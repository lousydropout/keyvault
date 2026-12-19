/** @jsxImportSource @solidjs/web */
import { createSignal, lazy, Loading, onCleanup } from "solid-js";
import { createOperation } from "../components/solidActor";
import { Button, Icon, SecretInput } from "../components/controls.solid";
import { createSessionGuard } from "../components/solidStore";
import { failure, github } from "./api";
import { GitHubTokenGuide } from "./GitHubLink.solid";

export type Account = { owner: string; token: string };
type Props = {
  setup?: boolean; name?: string;
  onConnect: (account: Account, active: () => boolean) => Promise<void> | void;
};
// Keep the optional device flow and its compiled templates out of store builds.
const DeviceSignIn = import.meta.env.VITE_GITHUB_CLIENT_ID
  ? lazy(() => import("./DeviceSignIn.solid"))
  : () => null;

export function Connect(props: Props) {
  const [token, setToken] = createSignal("");
  const { busy, begin, done } = createOperation();
  const [error, setError] = createSignal("");
  const alive = createSessionGuard();
  let request: AbortController | undefined;
  onCleanup(() => request?.abort());

  async function connect(getToken?: (signal: AbortSignal) => Promise<string>) {
    if (!begin()) return;
    setError("");
    const controller = new AbortController();
    request = controller;
    const active = () => alive() && !controller.signal.aborted;
    try {
      const value = getToken ? await getToken(controller.signal) : token().trim();
      if (!active()) return;
      const owner = await github(value, active).account();
      if (active()) await props.onConnect({ owner, token: value }, active);
    } catch (error) {
      if (active()) setError(failure(error));
    } finally {
      if (active()) done();
    }
  }

  return <div class="space-y-3">
    {props.setup ? <p class="hint">
      Use an existing short-lived token with <strong>Repository creation</strong> write access only.
      It can create repositories on your account before you can select one. Keyvault discards it after creation.
      If you don’t have one, go back and create the repo on GitHub.
    </p> : <GitHubTokenGuide name={props.name} />}
    <p class="hint">Keyvault sends this token to GitHub to verify your account. {props.setup ? "Use a separate token for sync." : "It encrypts your saved token in this browser."}</p>
    <SecretInput id="github-access" label={props.setup ? "One-time setup token" : "Repository token"}
      value={token()} disabled={busy()} onInput={e => setToken(e.currentTarget.value)} />
    <Button class="w-full" disabled={busy() || !token().trim()} onClick={() => connect()}>
      <Icon name="github" size={16} />{busy() ? "Connecting…" : "Connect GitHub"}
    </Button>
    {!props.setup && <Loading fallback={<p role="status">Loading device sign-in…</p>}>
      <DeviceSignIn busy={busy()} connect={connect} />
    </Loading>}
    {error() && <p role="alert">{error()}</p>}
  </div>;
}
