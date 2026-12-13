import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const extensionRequire = createRequire(path.resolve(__dirname, "../browser-extension/package.json"));

// Reuse the installed DOM test tooling, importing the actual extension hooks.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "../browser-extension/src"),
      "webextension-polyfill": extensionRequire.resolve("webextension-polyfill"),
    },
    dedupe: ["react", "react-dom"],
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["test/extension-hooks/**/*.test.tsx"],
  },
});
