import type { ReactNode } from "react";

const tones = {
  active: "text-emerald-300",
  off: "text-muted-foreground",
  working: "text-sky-300",
  warning: "text-amber-300",
};

export function SyncStatus({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return <span className={"flex items-center gap-2 " + tones[tone]}>
    <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
    <span>{children}</span>
  </span>;
}
