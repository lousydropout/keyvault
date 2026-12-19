import { createContext } from "react";
import { useBrowserStoreLocal } from "./useBrowserStore";
import type { IconMode, IconOptions } from "@/side_panel/iconAccess";
import { iconModeField } from "@/utils/localVault";

export const useIconMode = () => useBrowserStoreLocal<IconMode>(iconModeField, "manual");
export const SiteIcons = createContext<IconOptions | undefined>(undefined);
