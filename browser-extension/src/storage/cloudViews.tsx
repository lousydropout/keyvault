import { lazy, Suspense, type ComponentProps } from "react";
import type { Destination } from "./types";

const Copies = lazy(() => import("./Backups"));
const Setup = lazy(() => import("./CloudSetup").then(module => ({ default: module.CloudSetup })));
const Access = lazy(() => import("./CloudSetup").then(module => ({ default: module.CloudAccessForm })));
const loading = <p className="hint" role="status">Opening storage settings…</p>;

export const providerName = (target?: Destination) => target?.kind === "s3" ? "S3" : target ? "Google Drive" : "GitHub";

export function CloudSetup(props: ComponentProps<typeof Setup>) {
  return <Suspense fallback={loading}><Setup {...props}/></Suspense>;
}
export function CloudAccessForm(props: ComponentProps<typeof Access>) {
  return <Suspense fallback={loading}><Access {...props}/></Suspense>;
}

export function Backups(props: ComponentProps<typeof Copies>) {
  return <Suspense fallback={loading}><Copies {...props}/></Suspense>;
}
