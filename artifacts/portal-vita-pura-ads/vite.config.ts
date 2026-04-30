import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Vita Pura Ads Portal — egen Vite-app for ad-partnere (ekstern brukergruppe,
// IKKE intern admin-staff). Bygger til `dist/portal-vita-pura-ads/` og
// deployes på egen subdomene (planlagt: `partner.vitapura.no` /
// `ads.vitapura.no`). Snakker med admin-API-et via `/api/partner/*`.
//
// Følger samme split-mønster som Royal Tan-storefronten (Task #528):
// ingen avhengighet til admin-shellet, ingen delt Vite-config, ingen
// shadcn/ui — kun de få bibliotekene som brukes direkte i portalen.
//
// I dev: `npm run dev --workspace artifacts/portal-vita-pura-ads`.
// API-kall til `/api/partner/*` proxies til admin-serveren via
// `server.proxy` under.
const repoRoot = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(repoRoot, "shared"),
      react: path.resolve(repoRoot, "node_modules/react"),
      "react-dom": path.resolve(repoRoot, "node_modules/react-dom"),
      wouter: path.resolve(repoRoot, "node_modules/wouter"),
      "@tanstack/react-query": path.resolve(repoRoot, "node_modules/@tanstack/react-query"),
      "lucide-react": path.resolve(repoRoot, "node_modules/lucide-react"),
    },
    dedupe: ["react", "react-dom"],
  },
  server: {
    port: 5182,
    host: "0.0.0.0",
    proxy: {
      "/api": {
        target: process.env.VITE_API_TARGET || "http://localhost:5000",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(repoRoot, "dist/portal-vita-pura-ads"),
    emptyOutDir: true,
  },
});
