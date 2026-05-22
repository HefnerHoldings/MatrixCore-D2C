import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

export default defineConfig({
  test: {
    include: [resolve(here, "*.test.ts")],
    environment: "node",
    testTimeout: 20000,
  },
  resolve: {
    alias: {
      "@shared": resolve(root, "shared"),
    },
  },
});
