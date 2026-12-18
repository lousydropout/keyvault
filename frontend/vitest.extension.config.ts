import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const extensionRequire = createRequire(path.resolve(__dirname, "../browser-extension/package.json"));

// Reuse the installed DOM test tooling, importing the actual extension hooks.
export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname, "../browser-extension"),
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@vitest/coverage-v8": createRequire(import.meta.url).resolve("@vitest/coverage-v8"),
      "@": path.resolve(__dirname, "../browser-extension/src"),
      "webextension-polyfill": extensionRequire.resolve("webextension-polyfill"),
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["../frontend/src/test/setup.ts"],
    include: ["../frontend/test/extension-hooks/**/*.test.{ts,tsx}"],
    coverage: {
      include: ["src/**/*.{ts,tsx,js}"],
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "./coverage/hooks",
    },
  },
});
