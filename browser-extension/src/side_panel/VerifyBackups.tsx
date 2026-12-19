import type { Keys } from "@/sync/browserSync";
import { SolidScreen } from "@/components/SolidScreen";
import { mountVerifyBackups } from "./VerifyBackups.solid";

export function VerifyBackups(props: { keys: Keys }) {
  return <SolidScreen mount={mountVerifyBackups} props={props} />;
}
