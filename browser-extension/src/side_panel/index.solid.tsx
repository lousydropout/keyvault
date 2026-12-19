/** @jsxImportSource @solidjs/web */
import "@/index.css";
import { render } from "@solidjs/web";
import { createSignal, onSettled } from "solid-js";
import { VaultGate } from "./VaultGate.solid";
import { PasskeyPopup } from "./PasskeyPopup.solid";

function Dashboard(props: { logout: () => Promise<void> }) {
  let host!: HTMLDivElement;
  const [failed, setFailed] = createSignal(false);
  onSettled(() => {
    let disposed = false;
    let unmount: (() => void) | undefined;
    void import("./dashboard").then(({ mountDashboard }) => {
      if (!disposed && host.isConnected) unmount = mountDashboard(host, props.logout);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      unmount?.();
    };
  });
  return <>
    <div class="contents" ref={node => { host = node; }} />
    {failed() && <p role="alert" class="page">Could not load the vault. Close and reopen the Keyvault panel.</p>}
  </>;
}

render(() => location.hash === "#passkey-approval"
  ? <PasskeyPopup />
  : <VaultGate dashboard={logout => <Dashboard logout={logout} />} />, document.getElementById("root")!);
