import { useLayoutEffect, useRef } from "react";
import { mountBrowserImport, type ImportProps } from "./BrowserImport.solid";

// A parent sync can change the login list or status mid-preview. Forward the
// new props without restarting the actor or discarding the current choices.
export default function BrowserImport(props: ImportProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof mountBrowserImport>>();
  useLayoutEffect(() => {
    if (view.current) view.current.update(props);
    else view.current = mountBrowserImport(host.current!, props);
  }, [props]);
  useLayoutEffect(() => () => {
    view.current?.dispose();
    view.current = undefined;
  }, []);
  return <div className="contents" ref={host} />;
}
