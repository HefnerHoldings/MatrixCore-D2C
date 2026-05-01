import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// Storefront-template Vite-konfig — så enkel som mulig. Ingen plugin-
// avhengighet til admin-shellet. Pek `VITE_MATRIXCORE_BASE_URL` på
// admin-instansen og la SDK-en gjøre resten.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5180,
    host: "0.0.0.0",
  },
});
