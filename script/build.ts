import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile } from "fs/promises";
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
  // `dist/royal-tan/`. Bundles separat slik at Royal Tan-deploymenten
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
  // - dist/storefront-royal-tan.cjs → Royal Tan-deploymenten (Task #539)
  await Promise.all([buildServer(), buildStorefrontServer()]);
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
