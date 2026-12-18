/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled, Show } from "solid-js";
import browser from "webextension-polyfill";
import { render } from "@solidjs/web";
import { createActor } from "xstate";
import { awsUrl, newSetup, type S3Offer } from "../../../shared/s3Setup";
import { hostName } from "../../../shared/browserTransfer";
import { createActorSnapshot } from "../components/solidActor";
import { buttonVariants } from "../components/ui/buttonVariants";
import { s3ProvisionMachine } from "../machines/s3Provision.machine";
import { nativeConnectionError } from "../utils/nativeConnectionError";
import { sessionExpired, sessionId } from "../utils/localVault";
import { grant } from "./provider";
import { StorageError, type Bucket, type S3Access } from "./types";

export type S3SetupProps = {
  close: () => void; label: string; disabled?: boolean;
  onConnect: (target: Bucket, access: S3Access, active: () => boolean) => Promise<void>;
};

const command = "node agent-cli/dist/keyvault-browser.cjs";
const primary = buttonVariants({ className: "w-full" });
const cancel = buttonVariants({ variant: "ghost", className: "w-full" });

function S3Setup(props: () => S3SetupProps) {
  const actor = createActor(s3ProvisionMachine);
  const state = createActorSnapshot(actor);
  const [error, setError] = createSignal("");
  const [setupId, setSetupId] = createSignal("");
  const [expires, setExpires] = createSignal("");
  const plan = () => command + " s3 setup --region us-east-1 --to " + setupId();
  const [copied, setCopied] = createSignal(false);
  const [review, setReview] = createSignal({ account: "", url: "", region: "", code: "" });
  const session = sessionId();
  let port: chrome.runtime.Port | undefined;
  let offer: S3Offer | undefined;
  let deadline = 0;
  let timeout: ReturnType<typeof setTimeout>;
  let generation = 0;
  let mounted = true;
  function current(attempt: number) {
    return attempt === generation && sessionId() === session && !sessionExpired() && Date.now() < deadline;
  }
  function release() {
    generation++;
    clearTimeout(timeout);
    offer = undefined;
    const connection = port;
    port = undefined;
    connection?.disconnect();
  }
  function fail(message: string) {
    release();
    actor.send({ type: "STOP" });
    setError(message);
  }
  onSettled(() => {
    const removed = (change: { permissions?: readonly string[] }) => {
      if (change.permissions?.includes("nativeMessaging")) fail("Browser connection permission removed.");
    };
    browser.permissions.onRemoved.addListener(removed);
    return () => {
      mounted = false;
      browser.permissions.onRemoved.removeListener(removed);
      // The storage commit can navigate away before its promise resolves.
      // Stop new writes, but let a successful commit send the final receipt.
      if (!actor.getSnapshot().matches("saving")) release();
    };
  });
  const expired = "Connection expired. Start again for a new setup ID.";
  async function start() {
    if (!actor.getSnapshot().can({ type: "START" }) || props().disabled) return;
    release();
    const attempt = generation;
    actor.send({ type: "START" });
    setError("");
    setCopied(false);
    deadline = Date.now() + 30000;
    timeout = setTimeout(() => fail("The browser took more than 30 seconds to connect. Check for a permission prompt and try again."), 30000);
    let stage: "permission" | "key" | "host" = "permission";
    try {
      const granted = await chrome.permissions.request({ permissions: ["nativeMessaging"] });
      if (!current(attempt)) return;
      if (!granted) return fail("Browser connection permission declined. Choose Start connection and allow access to the local helper.");
      stage = "key";
      const { self, open } = await newSetup();
      if (!current(attempt)) return;
      deadline = self.until;
      stage = "host";
      const connection = port = chrome.runtime.connectNative(hostName);
      connection.onDisconnect.addListener(() => {
        const message = chrome.runtime.lastError?.message;
        if (attempt !== generation) return;
        if (Date.now() >= deadline) return fail(expired);
        if (actor.getSnapshot().matches("opening")) return fail(nativeConnectionError(message));
        fail("The helper disconnected after setup started. Check the CLI for any AWS changes before starting again.");
      });
      connection.onMessage.addListener(async message => {
        if (!current(attempt)) return;
        if (message?.type === "listening" && actor.getSnapshot().matches("opening")) {
          clearTimeout(timeout);
          timeout = setTimeout(() => fail(expired), deadline - Date.now());
          setSetupId(self.id);
          setExpires(new Date(deadline).toLocaleTimeString());
          actor.send({ type: "LISTENING" });
          return;
        }
        if (!actor.getSnapshot().matches("waiting")) return fail("Unexpected helper response. Start a new connection.");
        actor.send({ type: "OFFER" });
        try {
          const item = await open(message?.cipher);
          if (!current(attempt)) return;
          offer = item;
          setReview({ account: item.account, url: awsUrl(item), region: item.region, code: item.proof.slice(0, 8) });
          actor.send({ type: "REVIEW" });
        } catch { if (attempt === generation) fail("Could not verify the setup. Start again."); }
      });
      connection.postMessage(self);
    } catch (cause) {
      if (attempt !== generation) return;
      if (stage === "permission") return fail("The browser could not request native messaging permission. Reload Keyvault and retry from this panel.");
      if (stage === "key") return fail("Could not generate the temporary encryption key. Reopen Keyvault and retry.");
      fail(nativeConnectionError(cause instanceof Error ? cause.message : undefined));
    }
  }
  async function save() {
    const attempt = generation;
    const item = offer;
    if (!actor.getSnapshot().can({ type: "SAVE" }) || !item || props().disabled || !current(attempt)) return;
    actor.send({ type: "SAVE" });
    setError("");
    const url = awsUrl(item);
    const connect = props().onConnect;
    const active = () => mounted && current(attempt) && actor.getSnapshot().matches("saving");
    try {
      if (!await chrome.permissions.request(grant(url))) {
        throw new StorageError("Bucket access was declined in the browser. Retry and allow access to this bucket.");
      }
      if (!active()) return;
      await connect({ kind: "s3", url, region: item.region },
        { kind: "s3", id: item.id, secret: item.secret }, active);
      if (attempt !== generation || !port) return;
      port.postMessage({ proof: item.proof });
      // The host closes after forwarding the receipt. Disconnecting here can
      // drop the last native message before Chrome flushes it.
      port = undefined;
      actor.send({ type: "SAVED" });
      release();
    } catch (reason) {
      if (!mounted) return release();
      if (current(attempt)) {
        setError(reason instanceof StorageError ? reason.message :
          "Could not complete S3 setup. Check the network and browser permissions, then retry.");
        actor.send({ type: "RETRY" });
      }
    }
  }
  return <section class="surface space-y-3">
    <h3 class="font-medium">Set up S3 with the AWS CLI</h3>
    <Show when={state().matches("idle")}>
      <p class="hint">On Linux, sign in to the AWS CLI with a non-root profile. From the Keyvault repository run <code>bun run keyvault</code> and choose <strong>Connect a browser</strong> to install or update the helper.</p>
      <p class="hint">Extension ID <code class="block break-all select-all">{chrome.runtime.id}</code></p>
      <p class="hint">The CLI can create a private versioned bucket and a dedicated IAM user. AWS charges may apply. The new long-lived key stays in this browser’s encrypted storage.</p>
      <button type="button" class={primary} disabled={props().disabled} onClick={start}>Start connection</button>
    </Show>
    {state().matches("opening") && <p role="status">Connecting to the local CLI…</p>}
    <Show when={state().matches("waiting") || state().matches("decrypting")}>
      <p role="status" class="hint">Connected · Setup ID expires at {expires()}</p>
      <p class="hint">Choose <strong>Set up Amazon S3</strong> in the terminal, then <strong>Refresh connections</strong> if needed. Match the full ID and review the account, region and costs before confirming.</p>
      <code class="block break-all select-all">{setupId()}</code>
      <p class="hint">Keep both windows open. If you prefer command-line flags, use this plan and review its printed --apply command.</p>
      <code class="block text-xs break-all">{plan()}</code>
      <button type="button" class="text-action" onClick={async () => {
        try { await navigator.clipboard.writeText(plan()); setCopied(true); }
        catch { setError("Select the command above and copy it manually."); }
      }}>{copied() ? "Copied" : "Copy plan command"}</button>
    </Show>
    <Show when={state().matches("review") || state().matches("saving")}>
      <p>AWS account {review().account} · {review().region}</p>
      <code class="block text-xs break-all">{review().url}</code>
      <p>Compare the AWS account, region, bucket and code with the terminal.</p>
      <strong class="block font-mono text-lg">{review().code}</strong>
      <p class="hint">If all four match, click <strong>{props().label}</strong> below and allow access to the bucket. Otherwise cancel setup.</p>
      <button type="button" class={primary} disabled={props().disabled || state().matches("saving")} onClick={save}>
        {state().matches("saving") ? "Checking storage…" : props().label}
      </button>
    </Show>
    {error() && <p role="alert">{error()}</p>}
    <button type="button" class={cancel} disabled={state().matches("saving")} onClick={() => { release(); props().close(); }}>Cancel CLI setup</button>
  </section>;
}

export function mountS3Setup(host: HTMLElement, initial: S3SetupProps) {
  const [props, update] = createSignal(initial);
  const dispose = render(() => S3Setup(props), host);
  return { update, dispose };
}
