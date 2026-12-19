import { useIconMode } from "@/hooks/useSiteIcons";
import { SolidScreen } from "@/components/SolidScreen";
import { mountIconSettings } from "./preferences.solid";

export function SiteIconSettings() {
  const [mode, write, ready, error] = useIconMode();
  return <SolidScreen mount={mountIconSettings} props={{ mode, write, ready, failure: !!error }} />;
}
