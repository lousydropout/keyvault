import { transform } from "@solidjs/compiler";
import type { Plugin } from "vite";

// Scope Solid's DOM compiler to migrated components. Vite strips the remaining
// TypeScript, and the React plugin still owns regular .tsx files.
export const solidFiles = /\.solid\.tsx$/;
export function solidComponents(): Plugin {
  return {
    name: "keyvault-solid",
    enforce: "pre",
    transform(code, id) {
      if (!solidFiles.test(id)) return;
      return transform(code, { filename: id, sourceMap: true });
    },
  };
}
