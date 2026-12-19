import { SolidScreen } from "../components/SolidScreen";
import type { SetupProps } from "./setupSession";
import { mountCloudSetup } from "./CloudSetup.solid";

export function CloudSetup(props: SetupProps) {
  return <SolidScreen key={String(props.moving)} mount={mountCloudSetup} props={props} />;
}
