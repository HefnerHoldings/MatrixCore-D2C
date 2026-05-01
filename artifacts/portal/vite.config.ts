import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Generisk partner-portal — én Vite-app som kan serve _alle_ partnere/
// fronter. Tenant utledes ved oppstart fra:
//   1. `?tenant=<slug>` query-parameter (enkel for testing/dev)
//   2. `/t/<slug>/...` sti-prefiks (når én subdomene-deploy serverer flere)
//   3. Subdomene (f.eks. `vita-pura.partner.matrixcore.no` → `vita-pura`)
// Branding (logo, primærfarge, navn) hentes runtime fra
// `/api/storefront/v1/theme` — ingen hardkoding pr. partner i bundlen.
//
// Bygger til `dist/portal/` og deployes på én eller flere subdomener.
// Snakker med admin-API-et via `/api/partner/*`. Ingen avhengighet til
// admin-shellet eller -bundlen.
//
// I dev: `npm run dev --workspace artifacts/portal` (port 5182).
// API-kall til `/api/*` proxies til admin-serveren via `server.proxy`.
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
    outDir: path.resolve(repoRoot, "dist/portal"),
    emptyOutDir: true,
  },
});
