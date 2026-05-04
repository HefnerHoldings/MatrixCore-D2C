import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

// Vitest-konfig for client-side React-tester (admin-shell og co.).
// Kjøres fra repo-roten av `scripts/run-tests.sh`. Storefront-suiten
// har sin egen config under `artifacts/storefront-template/` og kjøres
// uavhengig — vi unngår å plukke den opp her ved å begrense `include`
// til `client/src/**/*.test.{ts,tsx}`.
//
// Vi har en separat fil i stedet for å gjenbruke `vite.config.ts`
// fordi sistnevnte laster Replit-spesifikke plugins (cartographer,
// runtime-error-overlay osv.) som ikke gir mening i et test-miljø.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./client/src"),
      "@shared": path.resolve(__dirname, "./shared"),
      "@assets": path.resolve(__dirname, "./attached_assets"),
      "@admin-nerve": path.resolve(__dirname, "./client/src/pages/admin/_shell"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["client/src/**/*.test.{ts,tsx}"],
    setupFiles: [path.resolve(__dirname, "./client/src/test/setup.ts")],
  },
});
