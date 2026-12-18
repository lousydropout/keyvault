import { FileText, KeyRound, RefreshCw, Settings, Wrench, Users, Plus, Mail, KeySquare } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useBrowserStore } from "@/hooks/useBrowserStore";
import { VIEW } from "@/constants/hookVariables";
import { useEffect } from "react";

export type View =
  | "All Credentials"
  | "Current Page"
  | "New Credential"
  | "Edit Credential"
  | "Secure notes"
  | "Contacts"
  | "Page messages"
  | "Generate Keypair"
  | "Encrypt message"
  | "Settings"
  | "Sync";

const tabs = [
  ["Vault", KeyRound, "Current Page"],
  ["Sync", RefreshCw, "Sync"],
  ["Settings", Settings, "Settings"],
] as const;
const tools = [
  ["New login", Plus, "New Credential"],
  ["Secure notes", FileText, "Secure notes"],
  ["Contacts", Users, "Contacts"],
  ["Page messages", Mail, "Page messages"],
  ["Message keys", KeySquare, "Generate Keypair"],
  ["Encrypt / decrypt", Mail, "Encrypt message"],
] as const;

export const Header = ({github = false}: {github?: boolean}) => {
  const [view, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const active = view === "Settings" || view === "Sync" ? view :
    view === "Secure notes" || view === "Page messages" || view === "Contacts" || view === "Encrypt message" || view === "Generate Keypair" ? "Tools" : "Vault";
  const style = (label: string) =>
    "flex flex-col gap-1 py-2 items-center text-xs font-medium border-b-2 hover:text-violet-200 " +
    (label === active ? "border-violet-400 text-violet-300" : "border-transparent text-muted-foreground");
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  return <nav aria-label="Main" className="sticky top-0 z-10 grid bg-background border-b px-3" style={{gridTemplateColumns: "repeat(4,1fr)"}}>
    {tabs.map(([label, Icon, target]) => <button key={label} className={style(label)}
      aria-current={active === label ? "page" : undefined} onClick={() => setView(target)}>
      <Icon size={18} />{label}
    </button>)}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={style("Tools")} aria-current={active === "Tools" ? "page" : undefined}>
          <Wrench size={18} />Tools
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="p-1.5 shadow-xl">
        {tools.filter(([, , target]) => (github ? target !== "Encrypt message" : target !== "Secure notes") && (import.meta.env.MODE !== "firefox" || target !== "Page messages")).map(([label, Icon, target]) => <DropdownMenuItem key={label} className="gap-2 p-2.5 cursor-pointer"
          onSelect={() => { void setView(target); }}>
          <Icon size={16} />{label}
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  </nav>;
};
