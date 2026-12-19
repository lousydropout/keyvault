import { SolidScreen } from "@/components/SolidScreen";
import type { View } from "@/components/header";
import { VIEW } from "@/constants/hookVariables";
import { useStoreWriter } from "@/hooks/useBrowserStore";
import { useChainInfo } from "./chain";
import { mountMessages } from "./encryptDecrypt.solid";

export function EncryptDecrypt() {
  const { chainId } = useChainInfo();
  const navigate = useStoreWriter<View>(VIEW, "Encrypt message", false);
  return <SolidScreen key={chainId} mount={mountMessages} props={{ chainId, navigate }}/>;
}
