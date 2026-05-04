import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import { metaImagesPlugin } from "./vite-plugin-meta-images";
import { mockApiPlugin } from "./vite-plugins/mockApiPlugin";
import { hubApiPlugin } from "./vite-plugins/hubApiPlugin";

const projectRoot = path.resolve(import.meta.dirname);
const sandboxRoot = path.resolve(projectRoot, "artifacts/mockup-sandbox");

export default defineConfig({
  plugins: [
    react(),
    runtimeErrorOverlay(),
    tailwindcss(),
    metaImagesPlugin(),
    mockApiPlugin({ mockApiRoot: sandboxRoot }),
    hubApiPlugin({ storageRoot: projectRoot }),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer(),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
      "@admin-nerve": path.resolve(import.meta.dirname, "client/src/pages/admin/_shell"),
      "@admin-nerve-lib": path.resolve(sandboxRoot, "src/lib"),
      "@admin-nerve-mockups": path.resolve(sandboxRoot, "src/components/mockups"),
      react: path.resolve(import.meta.dirname, "node_modules/react"),
      "react-dom": path.resolve(import.meta.dirname, "node_modules/react-dom"),
    },
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    // @xyflow/react og @dnd-kit/* må pre-bundles sammen med
    // react/react-dom så de ikke ender opp med en separat React-kopi
    // (gir "Invalid hook call / useState is null" fra ReactFlowProvider
    // og fra @dnd-kit sine SortableContext/DndContext-hooks). Listen
    // tvinger Vite til å re-optimalisere disse som én bundle og dele
    // React med host-appen — og hindrer at en *lazy* dep-discovery
    // (f.eks. når ProduktDetalj-drawer lastes for første gang) trigger
    // en mid-session reload som etterlater eksisterende sider med en
    // stale React-referanse.
    include: [
      "@xyflow/react",
      "@dnd-kit/core",
      "@dnd-kit/sortable",
      "@dnd-kit/utilities",
      "react",
      "react-dom",
      "react-dom/client",
    ],
  },
  css: {
    postcss: {
      plugins: [],
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) {
            return "vendor-recharts";
          }
          if (
            id.includes("node_modules/@tiptap") ||
            id.includes("node_modules/prosemirror-") ||
            id.includes("node_modules/@prosemirror")
          ) {
            return "vendor-tiptap";
          }
          if (id.includes("node_modules/framer-motion")) {
            return "vendor-framer-motion";
          }
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
      allow: [
        path.resolve(import.meta.dirname, "client"),
        path.resolve(import.meta.dirname, "shared"),
        path.resolve(import.meta.dirname, "attached_assets"),
        path.resolve(import.meta.dirname, "node_modules"),
        sandboxRoot,
      ],
    },
  },
});
