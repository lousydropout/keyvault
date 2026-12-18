import { useId, useState, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

type Props = {
  title: string;
  icon: LucideIcon;
  detail: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onChange?: (next: boolean) => void;
};

// Unmount closed controls so a hidden form cannot retain a token or passphrase.
export function SettingsGroup({ title, icon: Icon, detail, children, defaultOpen = false, open, onChange }: Props) {
  const [expanded, setExpanded] = useState(defaultOpen);
  const visible = open ?? expanded;
  const id = useId();
  return <section className="rounded-xl border bg-card">
    <h2>
      <button type="button" aria-expanded={visible} aria-controls={id} aria-label={title}
        aria-describedby={id + "-detail"} onClick={() => (onChange ?? setExpanded)(!visible)}
        className="w-full rounded-xl flex items-center gap-3 text-left p-3.5 hover:bg-secondary">
        <Icon aria-hidden size={18} className="text-violet-300 shrink-0" />
        <span className="flex-1 min-w-0">{title}
          <span id={id + "-detail"} className="hint block font-normal mt-0.5">{detail}</span>
        </span>
        <ChevronDown aria-hidden size={17} className={"shrink-0 text-muted-foreground " + (visible ? "rotate-180" : "")} />
      </button>
    </h2>
    <div id={id} hidden={!visible} className="border-t p-3.5 space-y-3">{visible && children}</div>
  </section>;
}
