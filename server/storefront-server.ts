// Task #539 — Standalone storefront-server.
//
// Dette er en bevisst minimal Express-prosess som KUN serverer den
// pre-byggede Ditt Produkt-fronten (`dist/royal-tan/`). Den deler ikke kode,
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
//
// Task #2176 — vi tracker også *hvor* slug-en kom fra slik at /healthz
// og /config.json kan rapportere `slugSource`. Det gjør at drift kan
// se om en front kjører på explicit env (`runtime`), default fallback
// (`default`), eller — for SDK-siden — bygg-tids `VITE_FRONT_SLUG`
// (`build`). På server-siden kan kun runtime/default oppstå; `build`
// er reservert for SDK-init i klient-bundlen.
const ENV_FRONT_SLUG = process.env.STOREFRONT_FRONT_SLUG || "";
const FRONT_SLUG = ENV_FRONT_SLUG || "royal-tan";
export type SlugSource = "runtime" | "build" | "default";
const FRONT_SLUG_SOURCE: SlugSource = ENV_FRONT_SLUG ? "runtime" : "default";

function timestamp(): string {
  return new Date().toISOString();
}

// Bygger den lille `<script>`-snutten som setter `window.__MATRIXCORE__`
// før resten av Vite-bundlen kjører. Vi sender bare felter som SDK-en
// (`packages/storefront-sdk/src/index.ts`) faktisk leser, og JSON-koder
// verdiene så vi slipper escape-bugs ved spesielle tegn i URL-en.
//
// `adminPreview` (Task #583) eksponeres bare når strikt true; default
// av i live-fronten så sluttkunder aldri havner i admin-modus. Admin-
// iframen som rendrer storefront-preview slår på flagget ved å hente
// `/?__adminPreview=1` (se `createStorefrontApp` under).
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
  adminPreview?: boolean;
}): string {
  const payload: Record<string, string | boolean> = { frontSlug: opts.frontSlug };
  if (opts.adminBaseUrl) payload.baseUrl = opts.adminBaseUrl;
  if (opts.adminPreview === true) payload.adminPreview = true;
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
  opts: { distDir?: string; adminBaseUrl?: string; frontSlug?: string; slugSource?: SlugSource } = {},
) {
  const distDir = opts.distDir ? path.resolve(opts.distDir) : DIST_DIR;
  const adminBaseUrl = opts.adminBaseUrl ?? ADMIN_BASE_URL;
  const frontSlug = opts.frontSlug ?? FRONT_SLUG;
  // Hvis kalleren ikke har sagt noe annet utleder vi kilden fra hvorvidt
  // de overstyrte slug-en eksplisitt. Når `frontSlug` ble sendt inn er
  // den per definisjon "runtime" (kalleren bestemte aktivt); ellers
  // arver vi modulnivå-kilden (env eller default).
  const slugSource: SlugSource =
    opts.slugSource ?? (opts.frontSlug !== undefined ? "runtime" : FRONT_SLUG_SOURCE);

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
  //
  // Task #583: To varianter cashes side-om-side — én default (live front)
  // og én med `adminPreview: true` (admin-iframen). Variant velges per
  // request basert på `?__adminPreview=1` i URL-en. Sluttkunder treffer
  // aldri preview-varianten med mindre admin lager en lenke til den
  // (forventet kun fra admin-skall der iframen settes opp).
  const configScript = buildRuntimeConfigScript({ adminBaseUrl, frontSlug });
  const previewConfigScript = buildRuntimeConfigScript({
    adminBaseUrl,
    frontSlug,
    adminPreview: true,
  });
  const cachedHtml: { live: string | null; preview: string | null } = {
    live: null,
    preview: null,
  };
  function readIndexHtml(preview: boolean): string | null {
    const key = preview ? "preview" : "live";
    if (cachedHtml[key] !== null) return cachedHtml[key];
    const indexPath = path.join(distDir, "index.html");
    if (!fs.existsSync(indexPath)) return null;
    const raw = fs.readFileSync(indexPath, "utf8");
    cachedHtml[key] = injectRuntimeConfig(raw, preview ? previewConfigScript : configScript);
    return cachedHtml[key];
  }

  function isAdminPreviewRequest(req: Request): boolean {
    const v = req.query["__adminPreview"];
    return v === "1" || v === "true";
  }

  function sendIndex(req: Request, res: Response): void {
    const preview = isAdminPreviewRequest(req);
    const html = readIndexHtml(preview);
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
      // Task #2176 — drift-introspeksjon: hvor kom slug-en fra?
      // `runtime` = explicit env (eller bootstrap), `default` = fallback.
      slugSource,
      distDir,
      time: timestamp(),
    });
  });

  // /config.json — samme runtime-config som injiseres i index.html, men
  // hentbar separat. Lar drift verifisere "hvilken admin tror fronten
  // den prater med?" uten å parse HTML, og fungerer som åpen rømnings-
  // luke om vi senere bytter til lazy fetch i SDK-en.
  app.get("/config.json", (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const preview = isAdminPreviewRequest(req);
    res.json({
      baseUrl: adminBaseUrl || null,
      frontSlug,
      // Task #2176 — speiler /healthz så drift kan verifisere kilden
      // uten å parse HTML. `runtime` | `build` | `default`.
      slugSource,
      // Speiler det som faktisk injiseres i HTML-en for samme request,
      // slik at admin kan dobbeltsjekke at iframen vil havne i preview-
      // modus før den lages. Felt utelates i live-svar (preview=false).
      ...(preview ? { adminPreview: true } : {}),
    });
  });

  // index.html må behandles av oss (med config-injeksjon), ikke av
  // express.static. Vi fanger derfor `/` og `/index.html` eksplisitt
  // FØR static-middlewaren, og setter `index: false` slik at static
  // ikke prøver å autoservere index.html for `/`.
  app.get(["/", "/index.html"], (req, res) => sendIndex(req, res));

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
  app.use("*", (req, res) => sendIndex(req, res));

  return { app, distDir, adminBaseUrl, frontSlug };
}

// Task #575 — Valgfri bootstrap fra admin-deploymenten. Når
// `STOREFRONT_BOOTSTRAP_ADMIN_URL` er satt henter vi `adminBaseUrl`
// + `frontSlug` fra `<bootstrap>/api/storefront/deploy-config` ved
// oppstart. Dette gjør at drift kan endre verdiene fra admin-UI-en
// (Task #575) og bare restarte storefront-prosessen — uten å SSH-e inn
// for å bytte env. Eksplisitt env-satt verdi vinner alltid (drift kan
// fortsatt overstyre lokalt om bootstrappen henger eller er ute).
//
// Eksportert (Task #902) slik at tester kan verifisere prioriterings-
// rekkefølgen (env vinner over bootstrap, fallback ved fetch-feil).
export async function bootstrapDeployConfig(): Promise<{
  adminBaseUrl: string;
  frontSlug: string;
  slugSource: SlugSource;
  distDir?: string;
}> {
  const explicitAdmin = process.env.STOREFRONT_ADMIN_BASE_URL || "";
  const explicitSlug = process.env.STOREFRONT_FRONT_SLUG || "";
  const explicitDistDir = process.env.STOREFRONT_DIST_DIR || "";
  const bootstrapUrl = process.env.STOREFRONT_BOOTSTRAP_ADMIN_URL;
  if (!bootstrapUrl) {
    return {
      adminBaseUrl: explicitAdmin,
      frontSlug: explicitSlug || "royal-tan",
      slugSource: explicitSlug ? "runtime" : "default",
      distDir: explicitDistDir || undefined,
    };
  }
  const url = `${bootstrapUrl.replace(/\/+$/, "")}/api/storefront/deploy-config`;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, { redirect: "manual", signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) {
      log(`bootstrap: HTTP ${res.status} fra ${url} — fortsetter med env-verdier`);
      return {
        adminBaseUrl: explicitAdmin,
        frontSlug: explicitSlug || "royal-tan",
        slugSource: explicitSlug ? "runtime" : "default",
        distDir: explicitDistDir || undefined,
      };
    }
    const body = (await res.json()) as {
      baseUrl?: string | null;
      frontSlug?: string | null;
      distDir?: string | null;
    };
    const fromBootstrap = (body.baseUrl ?? "").trim();
    const slugFromBootstrap = (body.frontSlug ?? "").trim();
    const distDirFromBootstrap = (body.distDir ?? "").trim();
    const effectiveSlug = explicitSlug || slugFromBootstrap || "royal-tan";
    // Både env- og bootstrap-slug regnes som "runtime" — drift kan
    // bytte fronten ved å endre env eller admin-konfigurasjon og
    // restarte storefront-prosessen, uten ny bundle.
    const slugSource: SlugSource =
      explicitSlug || slugFromBootstrap ? "runtime" : "default";
    return {
      adminBaseUrl: explicitAdmin || fromBootstrap || "",
      frontSlug: effectiveSlug,
      slugSource,
      distDir: explicitDistDir || distDirFromBootstrap || undefined,
    };
  } catch (err) {
    log(
      `bootstrap: kunne ikke hente ${url} (${err instanceof Error ? err.message : String(err)}) — bruker env-verdier`,
    );
    return {
      adminBaseUrl: explicitAdmin,
      frontSlug: explicitSlug || "royal-tan",
      slugSource: explicitSlug ? "runtime" : "default",
      distDir: explicitDistDir || undefined,
    };
  }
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
  // Bootstrap er fire-and-await — vi vil ha den ferdig før app-en bygges,
  // men hele oppstarten er fortsatt non-blocking på event-loopen.
  void (async () => {
    const boot = await bootstrapDeployConfig();
    startStorefrontServerWithConfig(boot);
  })();
}

function startStorefrontServerWithConfig(opts: {
  adminBaseUrl: string;
  frontSlug: string;
  slugSource?: SlugSource;
  distDir?: string;
}): void {
  const { app, distDir, adminBaseUrl, frontSlug } = createStorefrontApp(opts);
  const server = app.listen(PORT, "0.0.0.0", () => {
    log(`serving ${distDir} on port ${PORT}`);
    log(`front slug (runtime-injected): ${frontSlug} [source=${opts.slugSource ?? "runtime"}]`);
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
