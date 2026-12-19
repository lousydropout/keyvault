import { SolidScreen } from "@/components/SolidScreen";
import { mountNotes } from "./notes.solid";
import { PENDING_CREDS } from "@/constants/hookVariables";
import { useStoreSelection } from "@/hooks/useBrowserStore";
import { currentItems } from "@/utils/cloudItems";
import type { Cred } from "@/utils/credentials";

const summaries = (rows: Cred[]) => currentItems(rows, 4)
  .map(({ title, id, timestamp }) => ({ title, id, timestamp }))
  .sort((a, b) => b.timestamp - a.timestamp);

export function Notes() {
  const [notes, , ready, error] = useStoreSelection(PENDING_CREDS, [], summaries);
  return <SolidScreen mount={mountNotes} props={{ notes, ready, error }} />;
}
