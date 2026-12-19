import { createContext, useEffect } from "react";
import browser from "webextension-polyfill";
import { useBrowserStoreLocal } from "./useBrowserStore";
import { permission, supported } from "../side_panel/iconAccess";
import type { CloudItem } from "@/utils/credentials";
import { iconModeField } from "@/utils/localVault";

export type IconMode = "hidden" | "manual" | "automatic";
export const useIconMode = () => useBrowserStoreLocal<IconMode>(iconModeField, "manual");

// Reconcile external permission changes, including revocation while locked.
export function useIconAccess() {
  const [mode, write, ready] = useIconMode();
  useEffect(() => {
    if (!supported || !ready || mode !== "automatic") return;
    let active = true;
    const disable = () => {
      if (active) void write(current => current === "automatic" ? "manual" : current);
    };
    const removed = (grant: { permissions?: readonly string[] }) => {
      if (grant.permissions?.includes("favicon")) disable();
    };
    browser.permissions.onRemoved.addListener(removed);
    void chrome.permissions.contains(permission).then(granted => { if (!granted) disable(); }, disable);
    return () => { active = false; browser.permissions.onRemoved.removeListener(removed); };
  }, [mode, ready, write]);
  return ready ? mode : "hidden";
}
export type IconOptions = { icons: Map<string, CloudItem>; removed: Set<number>; auto: boolean };
export const SiteIcons = createContext<IconOptions | undefined>(undefined);
