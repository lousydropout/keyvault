import { SolidScreen } from "@/components/SolidScreen";
import { mountSync } from "./sync.solid";

export const Sync = (props: { cryptoKey: CryptoKey | null }) =>
  <SolidScreen mount={mountSync} props={props} />;
