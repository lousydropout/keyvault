import { SolidScreen } from "@/components/SolidScreen";
import { mountTransfer, type Props } from "./BrowserTransfer.solid";

export function BrowserTransfer(props: Props) {
  return <SolidScreen mount={mountTransfer} props={props} />;
}
