import { useLayoutEffect, useRef } from "react";

type View<P> = { update: (props: P) => void; dispose: () => void };

// Forward prop changes without restarting actors when the React parent syncs.
// Pass a stable module-level mount function and use a key if the screen changes.
export function SolidScreen<P>({ mount, props }: { mount: (host: HTMLElement, initial: P) => View<P>; props: P }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<View<P>>();
  useLayoutEffect(() => () => {
    view.current?.dispose();
    view.current = undefined;
  }, [mount]);
  useLayoutEffect(() => {
    if (view.current) view.current.update(props);
    else view.current = mount(host.current!, props);
  }, [mount, props]);
  return <div className="contents" ref={host} />;
}
