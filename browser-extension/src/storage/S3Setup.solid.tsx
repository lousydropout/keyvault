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
import { pendingS3 } from "./pendingS3";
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
  const pending = pendingS3();
  const [ready, setReady] = createSignal(false);
  const [savedAction, setSavedAction] = createSignal("");
  const [discarding, setDiscarding] = createSignal(false);
  const [review, setReview] = createSignal({ account: "", url: "", region: "", code: "" });
  const session = sessionId();
  let port: chrome.runtime.Port | undefined;
  let offer: S3Offer | undefined;
  let deadline = 0;
  let timeout: ReturnType<typeof setTimeout>;
  let generation = 0;
  let mounted = true;
  function current(attempt: number) {
    return attempt === generation && sessionId() === session && !sessionExpired() &&
      (!!savedAction() || Date.now() < deadline);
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
    void pending.preview().then(draft => {
      if (!mounted || session !== sessionId()) return;
      if (draft?.action) {
        setSavedAction(draft.action);
        setReview(draft);
        actor.send({ type: "RESUME" });
      }
      setReady(true);
    }).catch(() => setError("Could not read pending S3 setup. Unlock the vault and reopen this form."));
    const removed = (change: { permissions?: readonly string[] }) => {
      if (port && change.permissions?.includes("nativeMessaging")) fail("Browser connection permission removed.");
    };
    browser.permissions.onRemoved.addListener(removed);
    return () => {
      mounted = false;
      browser.permissions.onRemoved.removeListener(removed);
      // The storage commit can navigate away before its promise resolves.
      if (!actor.getSnapshot().matches("saving")) release();
    };
  });
  const expired = "Connection expired. Start again for a new setup ID.";
  async function start() {
    if (!ready() || !actor.getSnapshot().can({ type: "START" }) || props().disabled) return;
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
          if (item.pending) {
            const action = props().label;
            try {
              await pending.save(item, action);
              if (!current(attempt)) return;
              // Only acknowledge durable local storage. The browser can finish without a live CLI.
              connection.postMessage({ proof: item.proof });
              port = undefined;
              release();
              setSavedAction(action);
            } catch {
              return fail("Could not acknowledge the local setup. Reopen this form and check the terminal before retrying.");
            }
          } else {
            // Older CLIs wait for confirmation of the actual storage connection.
            offer = item;
          }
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
  async function discard() {
    try {
      await pending.clear(review().url);
      release();
      props().close();
    } catch { setError("Pending setup changed. Reopen the form."); }
  }
  async function save() {
    const attempt = generation;
    if (!actor.getSnapshot().can({ type: "SAVE" }) || props().disabled || !current(attempt)) return;
    actor.send({ type: "SAVE" });
    setError("");
    const url = review().url;
    const connect = props().onConnect;
    const active = () => mounted && current(attempt) && actor.getSnapshot().matches("saving");
    try {
      if (!await chrome.permissions.request(grant(url))) {
        throw new StorageError("Bucket access was declined in the browser. Retry and allow access to this bucket.");
      }
      if (!active()) return;
      const item = savedAction() ? await pending.read(url, props().label) : offer;
      if (!item || !active()) throw Error("Setup changed");
      await connect({ kind: "s3", url, region: item.region },
        { kind: "s3", id: item.id, secret: item.secret }, active);
      if (item.pending) await pending.clear(url);
      else {
        if (attempt !== generation || !port) return;
        port.postMessage({ proof: item.proof });
        port = undefined;
      }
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
    <Show when={ready() && state().matches("idle")}>
      <p class="hint">On Linux, sign in to the AWS CLI with a non-root profile. From the Keyvault repository run <code>bun run keyvault</code> and choose <strong>Connect a browser</strong> to install or update the helper.</p>
      <p class="hint">Extension ID <code class="block break-all select-all">{chrome.runtime.id}</code></p>
      <p class="hint">The CLI creates a private bucket and an IAM key. AWS charges may apply. This browser saves the encrypted settings for review. No vault data is uploaded until you approve.</p>
      <button type="button" class={primary} disabled={props().disabled} onClick={start}>Start connection</button>
      <details class="hint"><summary class="text-action">Can’t connect?</summary>
        In the terminal choose Manual setup. In a private terminal only, type SHOW to reveal the new key once. Choose Cancel CLI setup here, then copy the URL, region and keys into the manual form. Leave Session token blank.
      </details>
    </Show>
    {state().matches("opening") && <p role="status">Connecting to the local CLI…</p>}
    <Show when={state().matches("waiting") || state().matches("decrypting")}>
      <p role="status" class="hint">Connected · Setup ID expires at {expires()}</p>
      <p class="hint">Choose <strong>Set up Amazon S3</strong> in the terminal, then <strong>Refresh connections</strong> if needed. Match the full ID and review the account, region and costs before confirming.</p>
      <code class="block break-all select-all">{setupId()}</code>
      <p class="hint">Keep this panel open until the terminal confirms delivery. If you prefer command-line flags, use this plan and review its printed --apply command.</p>
      <code class="block text-xs break-all">{plan()}</code>
      <button type="button" class="text-action" onClick={async () => {
        try { await navigator.clipboard.writeText(plan()); setCopied(true); }
        catch { setError("Select the command above and copy it manually."); }
      }}>{copied() ? "Copied" : "Copy plan command"}</button>
    </Show>
    <Show when={state().matches("review") || state().matches("saving")}>
      {savedAction() && <p class="hint">Saved locally · You can close the terminal after delivery. Reopen Set up with AWS CLI to finish later. The AWS key remains active.</p>}
      <p>AWS account {review().account} · {review().region}</p>
      <code class="block text-xs break-all">{review().url}</code>
      <p>Compare the AWS account, region, bucket and code with the terminal.</p>
      {savedAction() && <p class="hint">To see the code again, run <code>bun run keyvault</code> and choose Review or clean up S3 setups.</p>}
      <strong class="block font-mono text-lg">{review().code}</strong>
      <Show when={!savedAction() || savedAction() === props().label} fallback={<p>This setup is for “{savedAction()}”. Return to that S3 form to finish.</p>}>
      <p class="hint">If all four match, click <strong>{props().label}</strong> below and allow access to the bucket.</p>
      <button type="button" class={primary} disabled={props().disabled || state().matches("saving") || discarding()} onClick={save}>
        {state().matches("saving") ? "Checking storage…" : props().label}
      </button>
      </Show>
      {savedAction() && state().matches("review") && <Show when={discarding()} fallback={
        <button type="button" class="text-action" onClick={() => setDiscarding(true)}>Discard pending setup</button>}>
        <p class="hint">This removes the local draft only. Use Review or clean up S3 setups in the CLI to revoke the key and remove the unused bucket.</p>
        <button type="button" class={cancel} onClick={discard}>Discard local draft</button>
        <button type="button" class={cancel} onClick={() => setDiscarding(false)}>Keep draft</button>
      </Show>}
    </Show>
    {error() && <p role="alert">{error()}</p>}
    <button type="button" class={cancel} disabled={state().matches("saving") || state().matches("decrypting")} onClick={() => { release(); props().close(); }}>
      {savedAction() ? "Finish later" : "Cancel CLI setup"}
    </button>
  </section>;
}

export function mountS3Setup(host: HTMLElement, initial: S3SetupProps) {
  const [props, update] = createSignal(initial);
  const dispose = render(() => S3Setup(props), host);
  return { update, dispose };
}
