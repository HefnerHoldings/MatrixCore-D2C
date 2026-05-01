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
// Brukes også som runtime-config injisert i index.html (Task #568) slik
// at SDK-en i bundlen leser admin-URL fra `window.__MATRIXCORE__` i
// stedet for en build-tids env-variabel.
const ADMIN_BASE_URL = process.env.STOREFRONT_ADMIN_BASE_URL || "";

// Hvilken front denne instansen serverer. Sendes med i runtime-config
// så SDK-en bruker riktig `X-Front-Slug` uten å være fast-bundlet inn.
const FRONT_SLUG = process.env.STOREFRONT_FRONT_SLUG || "royal-tan";

function timestamp(): string {
  return new Date().toISOString();
}

// Bygger den lille `<script>`-snutten som setter `window.__MATRIXCORE__`
// før resten av Vite-bundlen kjører. Vi sender bare felter som SDK-en
// (`packages/storefront-sdk/src/index.ts`) faktisk leser, og JSON-koder
// verdiene så vi slipper escape-bugs ved spesielle tegn i URL-en.
//
// Sikkerhet:
//   - `</` blir til `\u003c/` så en URL aldri kan bryte ut av script-
//     blokken med f.eks. `</script>`. Linjeseparatorer (U+2028/U+2029)
//     er ulovlige i JS-strenger og må også escapes.
//   - Vi tomstrenger og dropper `baseUrl` om env ikke er satt — da skal
//     SDK-en feile tydelig på klienten i stedet for å sende kall til
//     "undefined".
export function buildRuntimeConfigScript(opts: {
  adminBaseUrl: string;
  frontSlug: string;
}): string {
  const payload: Record<string, string> = { frontSlug: opts.frontSlug };
  if (opts.adminBaseUrl) payload.baseUrl = opts.adminBaseUrl;
  const json = JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script>window.__MATRIXCORE__=${json};</script>`;
}

// Setter snippet inn i `<head>` slik at den evalueres FØR Vite-modulen
// (`<script type="module">` defererer til DOMContentLoaded). Idempotent:
// re-injekterer ikke om HTML-en allerede har en `__MATRIXCORE__`-blokk.
export function injectRuntimeConfig(html: string, snippet: string): string {
  if (html.includes("window.__MATRIXCORE__")) return html;
  if (html.includes("</head>")) {
    return html.replace("</head>", `    ${snippet}\n  </head>`);
  }
  if (/<body[\s>]/.test(html)) {
    return html.replace(/<body([\s>])/, `${snippet}<body$1`);
  }
  return snippet + html;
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

export function createStorefrontApp(
  opts: { distDir?: string; adminBaseUrl?: string; frontSlug?: string } = {},
) {
  const distDir = opts.distDir ? path.resolve(opts.distDir) : DIST_DIR;
  const adminBaseUrl = opts.adminBaseUrl ?? ADMIN_BASE_URL;
  const frontSlug = opts.frontSlug ?? FRONT_SLUG;

  const app = express();

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(
    compression({
      level: 6,
      threshold: 1024,
    }),
  );

  // Runtime-config (Task #568). Vi cacher den ferdig-injiserte HTML-en
  // i prosess-minnet siden bundlen aldri endrer seg uten en restart, og
  // alle restarts plukker uansett opp ny env-variabel. Dette holder oss
  // unna en disk-read per request.
  const configScript = buildRuntimeConfigScript({ adminBaseUrl, frontSlug });
  let cachedIndexHtml: string | null = null;
  function readIndexHtml(): string | null {
    if (cachedIndexHtml !== null) return cachedIndexHtml;
    const indexPath = path.join(distDir, "index.html");
    if (!fs.existsSync(indexPath)) return null;
    cachedIndexHtml = injectRuntimeConfig(fs.readFileSync(indexPath, "utf8"), configScript);
    return cachedIndexHtml;
  }

  function sendIndex(res: Response): void {
    const html = readIndexHtml();
    if (html === null) {
      const indexPath = path.join(distDir, "index.html");
      res.status(500).send(
        `Storefront-bundlen mangler: ${indexPath}. Kjør \`npm run build\` først.`,
      );
      return;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.send(html);
  }

  app.get("/healthz", (_req, res) => {
    const indexExists = fs.existsSync(path.join(distDir, "index.html"));
    res.json({
      ok: indexExists,
      service: "storefront-royal-tan",
      adminBaseUrl: adminBaseUrl || null,
      frontSlug,
      distDir,
      time: timestamp(),
    });
  });

  // /config.json — samme runtime-config som injiseres i index.html, men
  // hentbar separat. Lar drift verifisere "hvilken admin tror fronten
  // den prater med?" uten å parse HTML, og fungerer som åpen rømnings-
  // luke om vi senere bytter til lazy fetch i SDK-en.
  app.get("/config.json", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json({
      baseUrl: adminBaseUrl || null,
      frontSlug,
    });
  });

  // index.html må behandles av oss (med config-injeksjon), ikke av
  // express.static. Vi fanger derfor `/` og `/index.html` eksplisitt
  // FØR static-middlewaren, og setter `index: false` slik at static
  // ikke prøver å autoservere index.html for `/`.
  app.get(["/", "/index.html"], (_req, res) => sendIndex(res));

  app.use(
    express.static(distDir, {
      index: false,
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
  // wouter-rutene fungerer ved direkte-link / refresh. Denne går også
  // gjennom config-injeksjonen.
  app.use("*", (_req, res) => sendIndex(res));

  return { app, distDir, adminBaseUrl, frontSlug };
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
  const { app, distDir, adminBaseUrl, frontSlug } = createStorefrontApp();
  const server = app.listen(PORT, "0.0.0.0", () => {
    log(`serving ${distDir} on port ${PORT}`);
    log(`front slug (runtime-injected): ${frontSlug}`);
    if (adminBaseUrl) {
      log(`admin API base (runtime-injected): ${adminBaseUrl}`);
    } else {
      log(
        "STOREFRONT_ADMIN_BASE_URL er ikke satt — fronten har ingen admin å prate med " +
          "og SDK-en vil feile ved første kall. Sett env-variabelen og restart prosessen.",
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
