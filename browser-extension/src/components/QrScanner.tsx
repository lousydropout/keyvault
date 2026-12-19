import { SolidScreen } from "./SolidScreen";
import { mountQrScanner, type Props } from "./QrScanner.solid";

export function QrScanner(props: Props) {
  return <SolidScreen mount={mountQrScanner} props={props} />;
}
