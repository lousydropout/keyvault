import { SolidScreen } from "@/components/SolidScreen";
import type { View } from "@/components/header";
import { VIEW } from "@/constants/hookVariables";
import { useStoreWriter } from "@/hooks/useBrowserStore";
import { useCurrentTab } from "@/hooks/useCurrentTab";
import { mountDetection, type DetectionProps } from "./pageMessages.solid";

export function PageMessages(options: { github?: boolean; blocked?: boolean }) {
  const [tab, origin] = useCurrentTab(true);
  return <Detection id={tab?.id} origin={origin} manage {...options}/>;
}

export function Detection(props: Omit<DetectionProps, "navigate">) {
  const navigate = useStoreWriter<View>(VIEW, "Current Page", false);
  return <SolidScreen key={JSON.stringify([props.id, props.origin, props.github])}
    mount={mountDetection} props={{ ...props, navigate }}/>;
}
