import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import { mockupPreviewPlugin } from "./mockupPreviewPlugin";
import { mockApiPlugin } from "./mockApiPlugin";
import { hubApiPlugin } from "./hubApiPlugin";

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

export default defineConfig({
  base: basePath,
  plugins: [
    mockupPreviewPlugin(),
    // Task #2402 — sandbox-proxy `/__mock-api/` slås av i produksjonsbygget.
    // I dev/preview er den på by default. Settes eksplisitt med
    // `MOCK_API_DISABLED=1` (env) eller `{ enabled: false }`.
    mockApiPlugin({
      enabled:
        process.env.MOCK_API_DISABLED === "1"
          ? false
          : process.env.NODE_ENV !== "production",
    }),
    hubApiPlugin(),
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@blocks": path.resolve(import.meta.dirname, "..", "storefront-template", "src", "components", "blocks"),
      "@": path.resolve(import.meta.dirname, "src"),
      // Tving sandkassen til å bruke ROT-prosjektets React/react-dom slik at
      // wouter (som resolves fra root node_modules) og sandkasse-komponentene
      // deler EN react-instans. Uten dette får man "Cannot read properties of
      // null (reading 'useContext')" når wouter sin useSearch/useLocation
      // brukes inne i mockup-komponenter, fordi sandkassen ellers laster sin
      // egen lokale react fra artifacts/mockup-sandbox/node_modules/react.
      react: path.resolve(import.meta.dirname, "..", "..", "node_modules", "react"),
      "react-dom": path.resolve(import.meta.dirname, "..", "..", "node_modules", "react-dom"),
      "@tanstack/react-query": path.resolve(import.meta.dirname, "..", "..", "node_modules", "@tanstack", "react-query"),
    },
    dedupe: ["react", "react-dom", "@tanstack/react-query"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
  },
  server: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
      allow: [
        path.resolve(import.meta.dirname),
        path.resolve(import.meta.dirname, "..", "storefront-template"),
        path.resolve(import.meta.dirname, "..", "..", "node_modules"),
      ],
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
        secure: false,
      },
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
