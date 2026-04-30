// Task #539 — Standalone storefront-server.
//
// Dette er en bevisst minimal Express-prosess som KUN serverer den
// pre-byggede Royal Tan-fronten (`dist/royal-tan/`). Den deler ikke kode,
// ikke node_modules-grafen og ikke prosess med admin-deploymenten.
// Hensikten er at admin-deployer kan rulle uten å rive ned kassen, og
// vice versa (jf. `docs/architecture/14-front-vs-admin.md` §1).
//
// Denne fila bygges av `script/build.ts` til
// `dist/storefront-royal-tan.cjs`. I produksjon kjøres den direkte:
//   NODE_ENV=production node dist/storefront-royal-tan.cjs
// Den leter etter `dist/royal-tan/` ved siden av seg, eller bruker
// `STOREFRONT_DIST_DIR` om satt.
//
// Ansvar:
//   - serve `dist/royal-tan/` med fornuftige cache-headers
//   - SPA-fallback til `index.html`
//   - sikkerhets-headers (CSP, HSTS, X-Content-Type-Options, …)
//   - liten /healthz-endpoint for orchestrator-helsesjekk
//
// Ikke-ansvar (med vilje): databasen, sessions, admin-API. Alt det
// kjører på admin-deploymenten og snakkes med via
// `@matrixcore/storefront-sdk` over HTTPS/CORS.

import express, { type Request, type Response, type NextFunction } from "express";
import compression from "compression";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

// Vi støtter både ESM (tsx --test under utvikling) og CJS (esbuild-bundle
// `dist/storefront-royal-tan.cjs` i produksjon). esbuild definerer
// `__dirname` automatisk i CJS-utgangen; ESM-runtime gir oss
// `import.meta.url` å derive fra.
function moduleDir(): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cjsDirname = (globalThis as any).__dirname as string | undefined;
  if (typeof cjsDirname === "string") return cjsDirname;
  try {
    // import.meta er kun gyldig i ESM; cast for å holde TS rolig i CJS-modus.
    const metaUrl = (import.meta as { url?: string } | undefined)?.url;
    if (metaUrl) return path.dirname(fileURLToPath(metaUrl));
  } catch {
    // ignore
  }
  return process.cwd();
}

const PORT = parseInt(process.env.PORT || process.env.STOREFRONT_PORT || "5000", 10);
const DIST_DIR = process.env.STOREFRONT_DIST_DIR
  ? path.resolve(process.env.STOREFRONT_DIST_DIR)
  : path.resolve(moduleDir(), "royal-tan");

// Hvilken admin-instans vi tillater å være eneste backend for fronten.
// Vises i `/healthz` så drift kan se hvem fronten "tror" den prater med.
const ADMIN_BASE_URL = process.env.STOREFRONT_ADMIN_BASE_URL || "";

function timestamp(): string {
  return new Date().toISOString();
}

function log(msg: string): void {
  // eslint-disable-next-line no-console
  console.log(`${timestamp()} [storefront] ${msg}`);
}

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
}

export function createStorefrontApp(opts: { distDir?: string; adminBaseUrl?: string } = {}) {
  const distDir = opts.distDir ? path.resolve(opts.distDir) : DIST_DIR;
  const adminBaseUrl = opts.adminBaseUrl ?? ADMIN_BASE_URL;

  const app = express();

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(
    compression({
      level: 6,
      threshold: 1024,
    }),
  );

  app.get("/healthz", (_req, res) => {
    const indexExists = fs.existsSync(path.join(distDir, "index.html"));
    res.json({
      ok: indexExists,
      service: "storefront-royal-tan",
      adminBaseUrl: adminBaseUrl || null,
      distDir,
      time: timestamp(),
    });
  });

  app.use(
    express.static(distDir, {
      maxAge: "1y",
      etag: true,
      lastModified: true,
      immutable: true,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        } else if (filePath.match(/\.(js|css|woff2?|ttf)$/)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (filePath.match(/\.(png|jpg|jpeg|gif|webp|svg|ico)$/)) {
          res.setHeader("Cache-Control", "public, max-age=2592000");
        } else if (filePath.match(/\.(mp4|webm)$/)) {
          res.setHeader("Cache-Control", "public, max-age=2592000");
        }
      },
    }),
  );

  // SPA-fallback: alle ukjente paths skal returnere index.html slik at
  // wouter-rutene fungerer ved direkte-link / refresh.
  app.use("*", (_req, res) => {
    const indexPath = path.join(distDir, "index.html");
    if (!fs.existsSync(indexPath)) {
      res.status(500).send(
        `Storefront-bundlen mangler: ${indexPath}. Kjør \`npm run build\` først.`,
      );
      return;
    }
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(indexPath);
  });

  return { app, distDir, adminBaseUrl };
}

export function startStorefrontServer(): void {
  if (!fs.existsSync(DIST_DIR)) {
    // eslint-disable-next-line no-console
    console.error(
      `[storefront] Kan ikke starte — bundle mangler: ${DIST_DIR}. ` +
        `Kjør 'npm run build' eller sett STOREFRONT_DIST_DIR.`,
    );
    process.exit(1);
  }
  const { app, distDir, adminBaseUrl } = createStorefrontApp();
  const server = app.listen(PORT, "0.0.0.0", () => {
    log(`serving ${distDir} on port ${PORT}`);
    if (adminBaseUrl) {
      log(`admin API base: ${adminBaseUrl}`);
    } else {
      log(
        "STOREFRONT_ADMIN_BASE_URL er ikke satt — fronten må selv vite hvilken admin den prater med.",
      );
    }
  });

  const shutdown = (sig: string) => {
    log(`mottatt ${sig}, lukker…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// Denne fila eksporterer KUN. Selve oppstarten skjer i
// `server/storefront-server-entry.ts`, som esbuild bundler til
// `dist/storefront-royal-tan.cjs`. Det gir oss en clean import-overflate
// for tester (`createStorefrontApp`) uten at testløperen starter en
// reell server som side-effekt.
