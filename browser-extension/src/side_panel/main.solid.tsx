/** @jsxImportSource @solidjs/web */
import { Show } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "@/components/solidActor";
import { createSelection } from "@/components/solidStore";
import { STEP } from "@/constants/hookVariables";
import { DASHBOARD, GITHUB_DASHBOARD, SETUP_ENCRYPTION_KEY, WELCOME } from "@/constants/steps";
import { CloudDashboard } from "@/github/Dashboard.solid";
import { GitHubSetup } from "@/github/Setup.solid";
import { providerMachine } from "@/machines/wallet.machine";
import { CloudSetup } from "@/storage/CloudSetup.solid";
import { RestoreConnections } from "./SyncConnections.solid";
import { WalletDashboard } from "./walletDashboard.solid";
import { WalletSetup } from "./walletSetup.solid";

export function Root(props: { logout: () => void }) {
  const step = createSelection<number, number>(STEP, WELCOME, value => value);
  const { state, transition } = createWorkflow(createActor(providerMachine));
  const cancel = () => transition({ type: "BACK" });
  const onCloud = () => transition({ type: "CLOUD" });
  const onGitHub = () => transition({ type: "GITHUB" });

  return <Show keyed when={step.value()} fallback={step.error() && <p role="alert">Could not read local vault settings.</p>}>
    {current => {
      if (current === GITHUB_DASHBOARD) return <CloudDashboard logout={props.logout}/>;
      const moving = current === DASHBOARD;
      return <Show keyed when={state().value}>{provider => {
        if (provider === "cloud") return <CloudSetup moving={moving} cancel={cancel}/>;
        if (provider === "github") return <GitHubSetup moving={moving} cancel={cancel}/>;
        if (provider === "connections") return <RestoreConnections close={cancel}/>;
        if (moving) return <WalletDashboard onCloud={onCloud} onGitHub={onGitHub} logout={props.logout}/>;
        if (current !== WELCOME && current !== SETUP_ENCRYPTION_KEY) return <p role="alert">Unknown vault setup step.</p>;
        return <WalletSetup step={current} onCloud={onCloud} onGitHub={onGitHub}
          onRestore={() => transition({ type: "CONNECTIONS" })} />;
      }}</Show>;
    }}
  </Show>;
}
