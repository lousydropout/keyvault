import { transform } from "@solidjs/compiler";
import type { Plugin } from "vite";

// The extension and its test harness share the Solid DOM compiler.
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
