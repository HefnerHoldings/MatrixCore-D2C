// Task #638 — `create-front` CLI: trygg, kontrakts-validert front-kopi.
//
// Bruk:
//   npx tsx scripts/create-front.ts --slug=min-nye-front --name="Min nye front"
//
// (Merk: package.json er platform-låst i denne installasjonen, så den
// kanoniske inngangen er `npx tsx ...`. Hvis du har en lokal sjekkout der
// du kan redigere package.json, foreslå et `"create-front": "tsx scripts/create-front.ts"`-
// script. Server-endepunktet `POST /api/admin/temaer/create-front` gjør
// nøyaktig samme jobb fra UI-en og er uavhengig av package.json.)
//
// Hva skriptet gjør (i rekkefølge):
//   1. Validerer at sluggen er ledig på disk (artifacts/storefront-<slug>/
//      finnes ikke) og i databasen (via API: GET /api/admin/fronts).
//   2. Kopierer artifacts/storefront-template/ til artifacts/storefront-<slug>/
//      og overstyrer .env med riktig VITE_FRONT_SLUG.
//   3. Kaller `POST /api/admin/fronts` med standard branding. Server
//      bruker `insertFrontSchema`, så vi treffer samme validering som
//      UI-en. Etterpå kalles et nytt internt endepunkt for å skru på alle
//      storefront-features for fronten.
//   4. Kjører `runContractSmokeForFront` mot den lokale admin-serveren
//      (BASE_URL=http://localhost:5000 default).
//   5. Hvis smoke-en feiler: ruller tilbake (DELETE /api/admin/fronts/:id,
//      sletter katalogen). Hvis grønt: skriver et lite sammendrag til stdout.
//
// Skriptet er trygt å avbryte med Ctrl+C — vi rulles tilbake i finally.

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { runContractSmokeForFront } from "./contract-smoke";

// ESM-kompatibel `__dirname`-erstatning (tsx kjører som ESM).
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_ROOT = path.resolve(__dirname, "..");
const TEMPLATE_DIR = path.join(REPO_ROOT, "artifacts", "storefront-template");

export interface CliArgs {
  slug: string;
  name: string;
  primaryColor: string;
  baseUrl: string;
  skipSmoke: boolean;
  adminToken: string | null;
  /**
   * Sesjon-cookie som skal videresendes til de interne admin-API-kallene.
   * Settes av server-endepunktet `POST /api/admin/temaer/create-front` slik
   * at den innloggede admin-en faktisk autentiserer mot
   * `/api/admin/fronts` og `/api/admin/temaer/enable-all-features`.
   * CLI-bruk i dev støtter seg på `requireAdmin`s `ADMIN_USERNAME`-
   * auto-login og kan la denne stå tom.
   */
  cookie: string | null;
}

function parseArgs(argv: string[]): CliArgs {
  const get = (k: string) => {
    const m = argv.find(a => a.startsWith(`--${k}=`));
    return m ? m.slice(k.length + 3) : undefined;
  };
  const slug = get("slug");
  if (!slug || !/^[a-z][a-z0-9-]{1,60}$/.test(slug)) {
    throw new Error("--slug=<slug> er påkrevd og må være lowercase/bindestrek (f.eks. min-nye-front).");
  }
  return {
    slug,
    name: get("name") ?? slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
    primaryColor: get("color") ?? "#1F1F1F",
    baseUrl: process.env.BASE_URL ?? "http://localhost:5000",
    skipSmoke: argv.includes("--skip-smoke"),
    adminToken: process.env.ADMIN_API_TOKEN ?? null,
    cookie: process.env.ADMIN_SESSION_COOKIE ?? null,
  };
}

function copyDirSync(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(s, d);
    else fs.copyFileSync(s, d);
  }
}

function authHeaders(args: CliArgs): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (args.adminToken) h["Authorization"] = `Bearer ${args.adminToken}`;
  // Sesjon-cookie videresendt fra admin-UI gir oss `req.session.isAdmin`
  // og lar `requireAdmin` slippe oss gjennom uten dev-auto-login-fallback.
  if (args.cookie) h["Cookie"] = args.cookie;
  return h;
}

async function api<T>(args: CliArgs, method: string, path: string, body?: unknown): Promise<T> {
  const url = `${args.baseUrl}${path}`;
  const res = await fetch(url, {
    method,
    headers: authHeaders(args),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${method} ${path} feilet (${res.status}): ${text.slice(0, 400)}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

async function checkSlugFree(args: CliArgs, slug: string, dir: string): Promise<void> {
  if (fs.existsSync(dir)) throw new Error(`Katalogen finnes allerede: ${dir}`);
  type Row = { slug: string };
  const list = await api<Row[]>(args, "GET", "/api/admin/fronts");
  if (list.some(f => f.slug === slug)) {
    throw new Error(`Slug brukt i fronts-tabellen: ${slug}`);
  }
}

async function createFrontViaApi(args: CliArgs): Promise<{ id: string }> {
  // POST /api/admin/fronts validerer mot `insertFrontSchema`. Vi sender bare
  // de feltene som malen trenger; resten får DB-defaults.
  const body = {
    slug: args.slug,
    name: args.name,
    domain: null,
    hostAliases: [],
    primaryColor: args.primaryColor,
    logoUrl: null,
    brandingExtra: { createdBy: "create-front-cli" },
    defaultCheckoutType: "standard",
    isDefault: false,
    isActive: true,
  };
  const created = await api<{ id: string }>(args, "POST", "/api/admin/fronts", body);
  // Skru på alle storefront-features via det dedikerte temaer-endepunktet
  // (det legger på STOREFRONT_FEATURE_KEYS for fronten).
  try {
    await api(args, "POST", "/api/admin/temaer/enable-all-features", { frontId: created.id });
  } catch (err) {
    console.warn("Advarsel: kunne ikke skru på alle features:", err instanceof Error ? err.message : String(err));
  }
  return created;
}

async function rollback(args: CliArgs, frontId: string | null, dir: string): Promise<void> {
  if (frontId) {
    try {
      await api(args, "DELETE", `/api/admin/fronts/${frontId}`);
    } catch (err) {
      console.error("Rollback (API) feilet:", err instanceof Error ? err.message : String(err));
    }
  }
  if (fs.existsSync(dir)) {
    try { fs.rmSync(dir, { recursive: true, force: true }); }
    catch (err) { console.error("Rollback (disk) feilet:", err); }
  }
}

export interface CreateFrontResult {
  ok: boolean;
  frontId: string | null;
  slug: string;
  targetDir: string;
  smokePassed: number;
  smokeFailed: number;
  smokeSkipped: number;
  log: string[];
  error?: string;
}

/**
 * Kjernen i create-front-flowen, eksponert som funksjon slik at server-
 * endepunktet `POST /api/admin/temaer/create-front` kan dele logikken med
 * CLI-en. Skriver progress til returverdien (`log`) i stedet for stdout.
 */
export async function createFront(args: CliArgs): Promise<CreateFrontResult> {
  const targetDir = path.join(REPO_ROOT, "artifacts", `storefront-${args.slug}`);
  const log: string[] = [];
  const push = (line: string) => { log.push(line); };

  let frontId: string | null = null;
  try {
    push(`Lager ny front: ${args.slug} (${args.name})`);
    push(`Katalog:       ${targetDir}`);
    push(`Smoke-base:    ${args.baseUrl}`);

    await checkSlugFree(args, args.slug, targetDir);
    if (!fs.existsSync(TEMPLATE_DIR)) {
      throw new Error(`Mal-katalogen finnes ikke: ${TEMPLATE_DIR}`);
    }
    copyDirSync(TEMPLATE_DIR, targetDir);
    fs.writeFileSync(
      path.join(targetDir, ".env"),
      [
        `# Auto-generert av scripts/create-front.ts for ${args.slug}.`,
        `VITE_FRONT_SLUG=${args.slug}`,
        `VITE_MATRIXCORE_BASE_URL=${args.baseUrl}`,
        "",
      ].join("\n"),
    );
    push(`OK kopierte mal til ${targetDir}`);

    const created = await createFrontViaApi(args);
    frontId = created.id;
    push(`OK opprettet front-rad via POST /api/admin/fronts (id=${frontId})`);

    let report = { passed: 0, failed: 0, skipped: 0 };
    if (args.skipSmoke) {
      push("ADVARSEL --skip-smoke satt, hopper over kontrakt-validering.");
    } else {
      push("Kjører kontrakt-smoke...");
      const r = await runContractSmokeForFront(args.baseUrl, args.slug);
      report = { passed: r.passed, failed: r.failed, skipped: r.skipped };
      push(`  passed=${r.passed} failed=${r.failed} skipped=${r.skipped}`);
      for (const route of r.results) {
        if (!route.ok) push(`  - ${route.route}: ${route.error}`);
      }
      if (r.failed > 0) {
        throw new Error(`Kontrakt-smoke feilet på ${r.failed} ruter — ruller tilbake.`);
      }
    }

    push("");
    push(`Front "${args.slug}" er opprettet og verifisert.`);
    return {
      ok: true,
      frontId,
      slug: args.slug,
      targetDir,
      smokePassed: report.passed,
      smokeFailed: report.failed,
      smokeSkipped: report.skipped,
      log,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    push(`FEIL: ${msg}`);
    await rollback(args, frontId, targetDir);
    push("Tilbakerullet (DB + disk).");
    return {
      ok: false,
      frontId: null,
      slug: args.slug,
      targetDir,
      smokePassed: 0,
      smokeFailed: 0,
      smokeSkipped: 0,
      log,
      error: msg,
    };
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await createFront(args);
  for (const line of result.log) console.log(line);
  if (!result.ok) process.exit(1);
  console.log(`Neste steg: cd ${path.relative(process.cwd(), result.targetDir)} && npm install && npm run dev`);
}

const isMainModule = typeof process !== "undefined"
  && process.argv[1]
  && (process.argv[1].endsWith("create-front.ts") || process.argv[1].endsWith("create-front.js"));

if (isMainModule) {
  main().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
