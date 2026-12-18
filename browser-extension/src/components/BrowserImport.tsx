import { mountBrowserImport, type ImportProps } from "./BrowserImport.solid";
import { SolidScreen } from "./SolidScreen";

export default function BrowserImport(props: ImportProps) {
  return <SolidScreen mount={mountBrowserImport} props={props} />;
}
