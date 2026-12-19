import { SolidScreen } from "./SolidScreen";
import { mountAuthenticatorTransfer, type Props } from "./AuthenticatorTransfer.solid";

export function AuthenticatorTransfer(props: Props) {
  return <SolidScreen mount={mountAuthenticatorTransfer} props={props} />;
}
