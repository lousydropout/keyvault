/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, onSettled, Show } from "solid-js";
import { SensitiveExport } from "@/components/SensitiveExport.solid";
import { SettingsGroup } from "@/components/SettingsGroup.solid";
import { Button } from "@/components/controls.solid";
import { vaultFrequency } from "@/utils/localVault";

export type CloudStatus = { provider?: string; repo: string; pending: number; status: string };
type Props = {
  github?: CloudStatus;
  pending: number;
  prepareBackup?: () => Promise<() => void>;
  logout: () => void;
};

export function LogoutSection(props: Props) {
  return <SettingsGroup title="Log out" icon="logout" detail="Clears the vault from this browser">
    <LogoutReview {...props} />
  </SettingsGroup>;
}

function LogoutReview(props: Props) {
  const [open, setOpen] = createSignal(false);
  const target = createMemo(() => JSON.stringify([props.github?.provider, props.github?.repo, props.pending]));
  function Dialog() {
    let dialog!: HTMLDialogElement;
    let cancel!: HTMLButtonElement;
    const [accepted, setAccepted] = createSignal(false);
    const close = () => setOpen(false);
    onSettled(() => {
      dialog.addEventListener("cancel", close);
      if (dialog.showModal) dialog.showModal();
      else dialog.open = true;
      cancel.focus({ preventScroll: true });
      return () => {
        dialog.removeEventListener("cancel", close);
        dialog.close?.();
      };
    });
    return <dialog role="alertdialog" aria-modal="true" aria-labelledby="logout-title"
      aria-describedby={props.pending > 0 ? "logout-pending logout-info" : "logout-info"}
      ref={node => { dialog = node; }}
      class="review-dialog">
      <div class="review-body" tabindex={0} role="region" aria-label="Logout details">
        <h2 id="logout-title" tabindex={-1} class="text-lg font-semibold">Log out of this browser?</h2>
        <p id="logout-info" class="hint">
          This clears logins, authenticator keys, passkeys, vault keys, tokens and settings from this browser profile. It also clears contacts, message keys and received secrets from earlier versions. Remote copies stay in place.
          {!props.github && " Any wallet contacts saved in earlier versions exist only here. Logging out permanently removes this address book."}
        </p>
        <div class="rounded-lg bg-card p-3 space-y-2">
          <Show when={props.github}>{cloud => <div>
            <p class="font-medium break-all">{cloud().repo}</p>
            <p class="hint">{cloud().provider ?? "GitHub"} · {cloud().status}</p>
          </div>}</Show>
          {props.pending > 0 && <p id="logout-pending" class="text-amber-200">
            {props.pending === 1 ? "1 pending change" : props.pending + " pending changes"}. Cancel and sync first to keep your latest edits.
          </p>}
          <p class="hint">{props.github
            ? "To restore, you’ll need the vault backup file and access to the same " + (props.github.provider ?? "GitHub") + " storage. A local recovery code cannot restore cleared data."
            : "Save your vault backup file and export your logins before logging out. A local recovery code cannot restore cleared data."}</p>
          {props.prepareBackup && <SensitiveExport prepare={props.prepareBackup} />}
        </div>
        <label class="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" class="w-4 h-4 mt-0.5 shrink-0" checked={accepted()}
            aria-describedby={props.pending > 0 ? "logout-pending" : undefined}
            onChange={event => setAccepted(event.currentTarget.checked)} />
          I understand that unsynced changes will be lost.
        </label>
        <Button class="w-full" variant="destructive" disabled={!accepted()} onClick={() => { if (accepted()) props.logout(); }}>Log out and clear local vault</Button>
      </div>
      <div class="review-actions">
        <button type="button" autofocus ref={node => { cancel = node; }} class="rounded-lg w-full border border-input h-10 hover:bg-secondary" onClick={close}>Cancel</button>
      </div>
    </dialog>;
  }
  return <>
    <p class="hint">Logging out removes local data, including unsynced changes, and returns you to setup. {vaultFrequency() !== "device" && <>To keep your data here, use <strong>Lock vault</strong> instead.</>}</p>
    <Button variant="outline" class="w-full text-rose-300" onClick={() => setOpen(true)}>Review logout</Button>
    <Show keyed when={open() && target()}>{scope => scope && <Dialog />}</Show>
  </>;
}
