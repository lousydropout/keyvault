/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, onSettled, Show } from "solid-js";
import { createActor } from "xstate";
import { passkeyApprovalMachine } from "@/machines/passkey.machine";
import { createWorkflow } from "@/components/solidActor";
import { Button, Icon, SecretInput } from "@/components/controls.solid";
import { buttonVariants } from "@/components/ui/buttonVariants";
import { credentialOrigin } from "@/utils/credentialOrigin";
import { vaultFrequency } from "@/utils/localVault";
import { matchesRequest, type PasskeyRequest } from "@/utils/passkeys";
import type { LoginSummary } from "@/utils/loginIndex";
import { watchLoginIndex } from "@/utils/watchLoginIndex";

export type PromptProps = {
  freshUnlock?: boolean;
  request: PasskeyRequest;
  approve: (password: string, selection: string, base?: LoginSummary) => Promise<void>;
  cancel: (native: boolean) => void;
};

export function PasskeyDialog(props: PromptProps) {
  const { request } = props;
  const [logins, setLogins] = createSignal<LoginSummary[] | null>();
  const { state, transition } = createWorkflow(createActor(passkeyApprovalMachine));
  const busy = () => !state().matches("review");
  let dialog!: HTMLDialogElement;
  let deny!: HTMLButtonElement;
  onSettled(() => {
    const stop = watchLoginIndex(rows => setLogins(rows ?? null));
    const cancel = (event: Event) => { event.preventDefault(); decline(false); };
    dialog.addEventListener("cancel", cancel);
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    deny.focus();
    return () => {
      stop();
      dialog.removeEventListener("cancel", cancel);
      dialog.close?.();
    };
  });
  function decline(native: boolean) {
    if (transition({ type: native ? "BROWSER" : "DENY" })) props.cancel(native);
  }
  const approve: PromptProps["approve"] = async (password, selection, base) => {
    if (!transition({ type: "APPROVE" })) return;
    try {
      await props.approve(password, selection, base);
      transition({ type: "SUCCEEDED" });
    } catch { transition({ type: "FAILED" }); }
  };
  return <dialog ref={node => { dialog = node; }} role="alertdialog" aria-modal="true" aria-labelledby="passkey-title"
    aria-describedby="passkey-site" class="review-dialog">
    <div class="review-body" tabindex={0} role="region" aria-label="Passkey request details">
      <h2 id="passkey-title" tabindex={-1} class="flex gap-2 items-center text-lg font-semibold">
        <Icon name="fingerprint" size={21} class="text-violet-300"/>
        {request.kind === "create" ? "Create a passkey?" : "Sign in with a passkey?"}
      </h2>
      <div id="passkey-site" class="rounded-lg bg-card p-3 space-y-1 text-sm text-muted-foreground">
        <p class="break-all text-foreground font-medium">{request.origin}</p>
        <p>Passkey for <strong>{request.rpId}</strong></p>
        {request.kind === "create" && <p>Account · <bdi>{request.username}</bdi></p>}
      </div>
      <Show when={logins()} fallback={logins() === null
        ? <p role="alert">Could not read saved logins.</p> : <p role="status">Checking logins…</p>}>
        {rows => <PasskeyPrompt request={request} freshUnlock={props.freshUnlock} approve={approve}
          busy={busy()} error={state().matches({ review: "retry" })} logins={rows()} />}
      </Show>
    </div>
    <div class="review-actions justify-between">
      <button type="button" class="text-action" onClick={() => decline(true)} disabled={busy()}>Use browser instead</button>
      <button ref={node => { deny = node; }} autofocus type="button" class={buttonVariants({ variant: "outline", class: "shrink-0 whitespace-nowrap" })} disabled={busy()} onClick={() => decline(false)}>Deny</button>
    </div>
  </dialog>;
}

function PasskeyPrompt(props: Omit<PromptProps, "cancel"> & {
  logins: LoginSummary[]; busy: boolean; error: boolean;
}) {
  const { request } = props;
  const create = request.kind === "create";
  const keys = createMemo(() => props.logins.flatMap(login => login.passkeys ?? []).filter(key => matchesRequest(request, key)));
  const candidates = createMemo(() => props.logins.filter(login => credentialOrigin(login.url) === request.origin));
  const [selection, setSelection] = createSignal(create
    ? String(candidates().find(login => login.username === request.username)?.id ?? "new")
    : keys()[0]?.id ?? "");
  const base = () => candidates().find(login => String(login.id) === selection());
  const blocked = request.requireVerification && vaultFrequency() === "device";
  const verify = () => !props.freshUnlock && (vaultFrequency() === "idle" || request.requireVerification);
  const unavailable = () => create ? keys().length > 0 : !keys().length;
  const valid = () => create ? selection() === "new" || !!base() : keys().some(key => key.id === selection());

  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (props.busy || blocked || unavailable() || !valid()) return;
    const input = event.currentTarget.elements.namedItem("passphrase") as HTMLInputElement;
    const password = input?.value ?? "";
    if (input) input.value = "";
    await props.approve(password, selection(), base());
  }
  function focusRetry(error: HTMLParagraphElement) {
    // Submission disables the controls. Restore focus only if the user
    // hasn't already moved to another action while waiting.
    queueMicrotask(() => {
      if (!error.isConnected || (document.activeElement !== document.body && document.activeElement !== error.closest("dialog"))) return;
      const form = error.closest("form");
      form?.querySelector<HTMLElement>(verify() ? '[name="passphrase"]' : "select")?.focus();
      error.scrollIntoView?.({ block: "nearest" });
    });
  }
  return <form class="space-y-3" onSubmit={submit}>
    {blocked ? <p role="alert">This site requires verification. Add a passphrase in Settings or use the browser instead.</p> :
      unavailable() ? <p role="alert">{create ? "This passkey is already registered." : "No matching passkeys in this vault."}</p> : <>
      <label class="field">{create ? "Save to" : "Account"}
        <select class="w-full rounded-lg border border-input bg-background p-2 h-10" value={selection()} disabled={props.busy}
          aria-describedby={props.error && !verify() ? "passkey-error" : undefined}
          onChange={event => setSelection(event.currentTarget.value)}>
          {create ? <>
            <option value="new">New login</option>
            {candidates().map(login => <option value={login.id}>{login.username}</option>)}
          </> : keys().map(key => <option value={key.id}>{key.username} · {new Date(key.createdAt).toLocaleDateString()}</option>)}
        </select>
      </label>
      {verify() ? <SecretInput id="passkey-passphrase" label="Local vault passphrase" class="bg-background text-white"
        name="passphrase" required disabled={props.busy} aria-describedby={props.error ? "passkey-error" : undefined} /> :
        <p class="hint">Check the site and account before you confirm.</p>}
      {props.error && <p id="passkey-error" role="alert" class="text-red-300" ref={focusRetry}>
        Could not verify or complete this request. {verify() ? "Check the passphrase and login." : "Check the selected account and try again."}
      </p>}
      <Button type="submit" class="w-full" disabled={!valid() || props.busy}>{props.busy ? "Verifying…" : create ? "Save passkey" : "Sign in"}</Button>
    </>}
  </form>;
}
