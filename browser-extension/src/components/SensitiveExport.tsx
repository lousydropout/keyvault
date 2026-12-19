import { SolidScreen } from "./SolidScreen";
import { mountSensitiveExport, type Props } from "./SensitiveExport.solid";

export function SensitiveExport(props: Props) {
  return <SolidScreen mount={mountSensitiveExport} props={props} />;
}
