import type { CloudItem } from "@/utils/credentials";

export type IconMode = "hidden" | "manual" | "automatic";
export type IconOptions = { icons: Map<string, CloudItem>; removed: Set<number>; auto: boolean };

export const permission = { permissions: ["favicon"] };
export const supported = import.meta.env.MODE !== "firefox";
