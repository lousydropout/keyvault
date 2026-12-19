/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { tones } from "./syncTones";

export function SyncStatus(props: { tone: keyof typeof tones; children: JSX.Element }) {
  return <span class={"flex items-center gap-2 " + tones[props.tone]}>
    <span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-current" />
    <span>{props.children}</span>
  </span>;
}
