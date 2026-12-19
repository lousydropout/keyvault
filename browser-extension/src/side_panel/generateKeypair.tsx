import { SolidScreen } from "@/components/SolidScreen";
import type { View } from "@/components/header";
import { VIEW, PUBKEY } from "@/constants/hookVariables";
import { useBrowserStoreLocal, useStoreWriter } from "@/hooks/useBrowserStore";
import { useChainInfo } from "./chain";
import { mountKeypair } from "./generateKeypair.solid";

export function GenerateKeypair({ github = false }: { github?: boolean }) {
  const { chainId } = useChainInfo();
  const [wallet] = useBrowserStoreLocal<string>(PUBKEY, "");
  const navigate = useStoreWriter<View>(VIEW, "Generate Keypair", false);
  return <SolidScreen mount={mountKeypair} props={{ github, wallet, chainId, navigate }}/>;
}
