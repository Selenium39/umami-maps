import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: {
      index: "src/client/index.ts",
      "server/index": "src/server/index.ts",
      "react/index": "src/react/index.tsx",
    },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    external: ["react"],
  },
  {
    // Self-mounting browser bundle for plain <script> usage (CDN friendly)
    entry: { embed: "src/client/embed.ts" },
    format: ["iife"],
    globalName: "UmamiMaps",
    minify: true,
    sourcemap: true,
    outExtension: () => ({ js: ".global.js" }),
  },
]);
