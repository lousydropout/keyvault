import { SolidScreen } from "../components/SolidScreen";
import type { SetupProps } from "../storage/setupSession";
import { mountGitHubSetup } from "./Setup.solid";

export function GitHubSetup(props: SetupProps) {
  return <SolidScreen key={String(props.moving)} mount={mountGitHubSetup} props={props} />;
}
