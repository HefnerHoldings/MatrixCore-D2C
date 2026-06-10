import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile, writeFile, mkdir } from "fs/promises";
import { execFileSync } from "child_process";
import path from "path";

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@google/generative-ai",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "pg",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function buildAdmin() {
  console.log("building admin client (dist/public)...");
  await viteBuild();
}

async function buildRoyalTan() {
  console.log("building royal-tan storefront (dist/royal-tan)...");
  // Egen Vite-app med eget config-fil. Bygger til dist/royal-tan og er
  // 100% uavhengig av admin-bundlen — eneste delte avhengighet er
  // `@matrixcore/storefront-sdk` + `shared/contracts/storefront-v1.ts`.
  const royalTanRoot = path.resolve("artifacts/storefront-royal-tan");
  await viteBuild({
    configFile: path.join(royalTanRoot, "vite.config.ts"),
    root: royalTanRoot,
  });
}

async function buildPartnerPortal() {
  console.log("building partner portal (dist/portal)...");
  // Task #541 — partner-portalen ut av admin-bundlen. Egen Vite-app for
  // ad-partnere (ekstern brukergruppe), bygger til `dist/portal/` og
  // deployes på en eller flere subdomener. Snakker med admin-API-et via
  // `/api/partner/*`. Ingen avhengighet til admin-shellet.
  //
  // Task #703 — én generisk bundle for alle partnere. Tenant utledes
  // runtime fra subdomene/sti/query-parameter, og branding hentes fra
  // `/api/storefront/v1/theme` ved første mount. Ny partner kobles til
  // ved DNS + `fronts`-rad; ingen ny build kreves.
  const partnerRoot = path.resolve("artifacts/portal");
  await viteBuild({
    configFile: path.join(partnerRoot, "vite.config.ts"),
    root: partnerRoot,
  });
}

async function buildServer() {
  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/index.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });
}

async function buildStorefrontServer() {
  // Task #539 — egen, minimal Express-prosess som KUN serverer
  // `dist/royal-tan/`. Bundles separat slik at Ditt Produkt-deploymenten
  // ikke trenger admin-koden for å kunne servere statiske filer.
  console.log("building storefront server (dist/storefront-royal-tan.cjs)...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  // Bundle samme allowlist som admin-serveren — fronten trenger bare
  // express + compression i praksis, men allowlisten gir lik runtime-
  // overflate.
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/storefront-server-entry.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/storefront-royal-tan.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });
}

// Task #1437 — skriv ekte deploy-tid + commit-sha til `dist/build-info.json`
// slik at `/api/admin/build-info` i produksjon kan vise nøyaktig
// build/deploy-tidspunkt selv når git-historikken ikke er med i bundlen og
// `dist/index.cjs` har en annen mtime enn faktisk build (f.eks. når
// deployet kopierer artefakten flere ganger).
async function writeBuildInfoArtifact() {
  const buildTimestamp = (process.env.BUILD_TIMESTAMP || new Date().toISOString()).trim();

  let commitSha: string | null = (process.env.BUILD_COMMIT_SHA || "").trim() || null;
  if (!commitSha) {
    try {
      commitSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 1500,
      }).toString().trim() || null;
    } catch {
      commitSha = null;
    }
  }

  let version: string | null = null;
  try {
    const pkg = JSON.parse(await readFile("package.json", "utf-8")) as { version?: unknown };
    if (typeof pkg.version === "string" && pkg.version.trim()) version = pkg.version.trim();
  } catch {
    version = null;
  }

  const payload = JSON.stringify(
    { buildTimestamp, commitSha, version },
    null,
    2,
  );
  await mkdir("dist", { recursive: true });
  await writeFile(path.resolve("dist/build-info.json"), payload, "utf-8");
  console.log(`wrote dist/build-info.json (buildTimestamp=${buildTimestamp}, commitSha=${commitSha ?? "n/a"})`);
}

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  // Bygg klient-artefaktene parallelt — admin, royal-tan og partner-
  // portalen deler ingen Vite-config og ingen entry-points lenger, så de
  // kan rulles samtidig. Hvis én feiler skal det IKKE blokkere de andre
  // (de deployes separat), men under `npm run build` vil vi se alle
  // feilene.
  await Promise.all([buildAdmin(), buildRoyalTan(), buildPartnerPortal()]);

  // Server-bundlene har ingen avhengigheter til hverandre — bygges parallelt.
  // - dist/index.cjs            → admin-deploymenten
  // - dist/storefront-royal-tan.cjs → Ditt Produkt-deploymenten (Task #539)
  await Promise.all([buildServer(), buildStorefrontServer()]);

  await writeBuildInfoArtifact();
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
