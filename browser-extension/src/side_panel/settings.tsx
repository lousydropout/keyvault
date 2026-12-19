import { useContext } from "react";
import { SolidScreen } from "@/components/SolidScreen";
import { LogoutContext } from "./logoutContext";
import { mountSettingsPanel } from "./settings.solid";
import type { WalletOptions } from "./walletSettings.solid";
import type { CloudStatus } from "./logout.solid";

export function Settings(props: WalletOptions & { github?: CloudStatus }) {
  const logout = useContext(LogoutContext);
  return <SolidScreen mount={mountSettingsPanel} props={{ ...props, logout }} />;
}
