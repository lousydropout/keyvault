import { SolidScreen } from "./SolidScreen";
import { mountAuthenticatorQr, type Props } from "./AuthenticatorQr.solid";

export function AuthenticatorQr(props: Props) {
  return <SolidScreen mount={mountAuthenticatorQr} props={props} />;
}
