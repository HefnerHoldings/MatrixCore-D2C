import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

const repoRoot = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(repoRoot, "./shared"),
      "@matrixcore/storefront-sdk": path.resolve(
        repoRoot,
        "./packages/storefront-sdk/src/index.ts",
      ),
    },
  },
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    root: repoRoot,
    include: [
      "artifacts/storefront-template/src/**/*.test.{ts,tsx}",
      "artifacts/storefront-royal-tan/src/**/*.test.{ts,tsx}",
      "packages/storefront-sdk/src/**/*.test.ts",
    ],
    setupFiles: [path.resolve(__dirname, "./src/test/setup.ts")],
  },
});
