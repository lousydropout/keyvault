import { useStoreSelection } from "./useBrowserStore";
import { primaryField, type Primary } from "@/github/storage";
import { listConnections, review, type ConnectionDraft } from "@/storage/connectionTransfer";
import { incomingConnectionsField } from "@/utils/localVault";

export const useIncoming = () => useStoreSelection(incomingConnectionsField, {} as ConnectionDraft, review);
export const useConnections = () => useStoreSelection(primaryField, null as Primary | null, listConnections)[0];
