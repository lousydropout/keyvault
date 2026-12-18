import { solidComponents, solidFiles } from "../browser-extension/solid-plugin";
import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const extensionRequire = createRequire(path.resolve(__dirname, "../browser-extension/package.json"));

// Reuse the installed DOM test tooling, importing the actual extension hooks.
export default defineConfig({
  plugins: [solidComponents(), react({ exclude: solidFiles })],
  root: path.resolve(__dirname, "../browser-extension"),
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "../browser-extension/src") },
      { find: "webextension-polyfill", replacement: extensionRequire.resolve("webextension-polyfill") },
      // jsdom runs in a Node worker, which otherwise resolves Solid's server renderer.
      { find: /^solid-js$/, replacement: path.join(path.dirname(extensionRequire.resolve("solid-js")), "solid.dev.js") },
      { find: /^@solidjs\/web$/, replacement: path.join(path.dirname(extensionRequire.resolve("@solidjs/web")), "web.dev.js") },
    ],
  },
  test: {
    // Keep the DOM exports for Solid inside jsdom, including under Bun's isolated linker.
    server: { deps: { inline: [/\/(solid-js|@solidjs\/(web|signals))\//] } },
    globals: true,
    environment: "jsdom",
    setupFiles: ["../frontend/src/test/setup.ts"],
    include: ["../frontend/test/extension-hooks/**/*.test.{ts,tsx}"],
    coverage: {
      include: ["src/**/*.{ts,tsx,js}"],
      exclude: ["src/**/*.test.*", "src/**/__tests__/**", "src/**/*.d.ts"],
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "./coverage/hooks",
    },
  },
});
