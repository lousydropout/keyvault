import { SolidScreen } from "./SolidScreen";
import { mountResult, type Props } from "./VerificationResult.solid";

export function VerificationResult(props: Props) {
  return <SolidScreen mount={mountResult} props={props} />;
}
