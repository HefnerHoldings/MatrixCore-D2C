// Vite library-build for matrixcore.js drop-in bundle (Task #2863).
// Produserer en liten IIFE-kjerne som dynamisk laster ESM-chunks
// per modul. Output havner i `dist/` og er klar for opplasting til
// object-storage / CDN under `/v1/`.
import { defineConfig } from "vite";
import { resolve } from "path";

const VERSION = process.env.MC_VERSION ?? "1.0.0";

export default defineConfig({
  define: {
    __MC_VERSION__: JSON.stringify(VERSION),
  },
  build: {
    target: "es2018",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(__dirname, "src/index.ts"),
      output: {
        format: "es",
        entryFileNames: "matrixcore.js",
        chunkFileNames: "modules/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
        manualChunks(id) {
          const m = id.match(/src\/modules\/([^/.]+)\.ts/);
          if (m) return `mc-${m[1]}`;
          return undefined;
        },
      },
    },
    minify: "esbuild",
    reportCompressedSize: true,
  },
});
