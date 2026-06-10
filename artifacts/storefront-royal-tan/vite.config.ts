import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Ditt Produkt storefront — egen Vite-app. Snakker KUN med admin-API-et via
// `@matrixcore/storefront-sdk`. Ingen avhengighet til admin-shellet.
//
// I dev: `VITE_MATRIXCORE_BASE_URL=http://localhost:5000 npm run dev`.
// I produksjon: bygg, deploy, peker domenet på artefakten.
//
// Vi peker `node_modules` på rot-reposen så Ditt Produkt kan kjøre uten
// egen `npm install` i utviklings-modus. Når Ditt Produkt deployes som
// stand-alone artefakt (egen container) kjøres `npm install` her, og
// alias-rotet er irrelevant.
const repoRoot = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(repoRoot, "shared"),
      "@matrixcore/storefront-sdk": path.resolve(repoRoot, "packages/storefront-sdk/src/index.ts"),
    },
    dedupe: ["react", "react-dom"],
  },
  server: {
    port: 5181,
    host: "0.0.0.0",
  },
  build: {
    outDir: path.resolve(repoRoot, "dist/royal-tan"),
    emptyOutDir: true,
  },
});
