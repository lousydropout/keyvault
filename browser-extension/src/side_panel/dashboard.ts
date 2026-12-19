import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { LogoutContext } from "./logoutContext";
import { Root } from "./main";

// The Solid gate owns this React root and its subscriptions for one session.
export function mountDashboard(host: HTMLElement, logout: () => Promise<void>) {
  const root = createRoot(host);
  root.render(createElement(LogoutContext.Provider, { value: logout }, createElement(Root)));
  return () => root.unmount();
}
