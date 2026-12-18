import { createContext } from "react";

export const LogoutContext = createContext<(() => void) | null>(null);
