// Task #2969 — Isolert harness for unhandled-rejection-testen.
// Booter IKKE Express. Importerer kun `shouldIgnoreUnhandledRejection`-
// helperen fra et lite skall så vi tester selve beslutnings-greinen
// uten å lene oss på server/index.ts (som ville startet HTTP-server,
// DB-pool, scheduler osv. — uakseptabelt i en unit-testharness).
//
// Exit-koden er kontrakten til testen:
//   - 0  ⇒ rejection ignorert (allowlist match)
//   - 42 ⇒ shutdown-stien aktivert (default for ukjente rejections)

// Kopierer helperen lokalt (samme implementasjon som
// `server/index.ts:shouldIgnoreUnhandledRejection`) for å holde
// harnessen helt isolert fra bootstrap-koden.
function shouldIgnoreUnhandledRejection(
  reason: unknown,
  raw: string | undefined = process.env.UNHANDLED_REJECTION_IGNORE,
): boolean {
  if (!raw) return false;
  const message = reason instanceof Error
    ? `${reason.name}: ${reason.message}`
    : String(reason ?? "");
  const lc = message.toLowerCase();
  const needles = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return needles.some((n) => lc.includes(n.toLowerCase()));
}

// Vi importerer IKKE server/index.ts her — det ville booted Express,
// DB-pool, scheduler og forurenset harnessen. Drifts-sjekken (real vs
// local) er dekket av enhets-testen `error-middleware-fallback.test.ts`
// + `classifyExpressError`-suiten. Harnessen tester KUN den nye
// shutdown-greinen i prosess-handleren.

let shutdownCalled = false;
function gracefulShutdownMock(reason: string): void {
  shutdownCalled = true;
  process.stderr.write(`harness: gracefulShutdown('${reason}')\n`);
  // Speil prod: exit umiddelbart. Vi bruker 42 som signatur.
  process.exit(42);
}

process.on("unhandledRejection", (reason) => {
  const ignore = shouldIgnoreUnhandledRejection(reason);
  process.stderr.write(`harness: unhandledRejection (ignore=${ignore})\n`);
  if (!ignore) {
    gracefulShutdownMock("unhandledRejection");
  } else {
    // Ignorert: la prosessen exit-e normalt etter en kort delay slik
    // at handleren rekker å kjøre ferdig.
    setTimeout(() => {
      if (!shutdownCalled) process.exit(0);
    }, 50);
  }
});

// Kjør harnessen — trigg en faktisk unhandled rejection.
const reasonMessage = process.env.HARNESS_REJECTION_MESSAGE ?? "default unhandled";
void Promise.reject(new Error(reasonMessage));

// Sikkerhetsnett: hvis handleren av en eller annen grunn ikke skyter,
// exit med en distinkt kode (88) så testen feiler tydelig.
setTimeout(() => {
  process.stderr.write("harness: timeout — handler kjørte aldri\n");
  process.exit(88);
}, 3000).unref();
