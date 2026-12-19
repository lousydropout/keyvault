import { SolidScreen } from "@/components/SolidScreen";
import { mountRestoreConnections } from "./SyncConnections.solid";

export function RestoreConnections(props: { close: () => void }) {
  return <SolidScreen mount={mountRestoreConnections} props={props} />;
}
