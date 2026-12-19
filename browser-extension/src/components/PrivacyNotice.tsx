import { SolidScreen } from "./SolidScreen";
import { mountNotice } from "./PrivacyNotice.solid";

export function PrivacyNotice() {
  return <SolidScreen mount={mountNotice} props={{}} />;
}
