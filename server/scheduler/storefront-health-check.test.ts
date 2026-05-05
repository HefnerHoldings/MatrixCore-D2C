// Task #900 — Tester for live-statussjekken av storefronten.
//
// Vi dekker tre nivåer:
//
//   1. Wiring-tester (uten DB): verifiserer at scheduler/index.ts faktisk
//      importerer og kaller `processStorefrontHealthCheck`, og at jobben
//      står i `executed`-listen så feilet tikk får riktig label.
//   2. Type-/notification-wiring: `storefront_down` finnes i
//      `NotificationType` + `CRITICAL_TYPES` (ellers ville varselet havne
//      på "info"-tone og ikke kringkastes på websocket).
//   3. Atferd: en ekte HTTP-server kjøres lokalt, env settes til den, og
//      vi verifiserer at flere mislykkede prober kryss-er terskelen og at
//      en påfølgende OK-probe nullstiller telleren. DB-state inspiseres
//      via `getSystemSetting`. Hopper over hvis `DATABASE_URL` mangler.
import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Server } from "node:http";
import { AddressInfo } from "node:net";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring-tester (alltid på, ingen DB) ---------------------------------

nodeTest("scheduler/index.ts importerer og kaller processStorefrontHealthCheck", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processStorefrontHealthCheck.*await import\("\.\/storefront-health-check"\)/s,
    "scheduler/index.ts må importere prosessoren",
  );
  assert.match(src, /processStorefrontHealthCheck\(\)/);
});

nodeTest("scheduler-listen registrerer StorefrontHealthCheck i runQuickTasks", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  // Listen brukes til å mappe Promise.allSettled-resultater til logg-navn,
  // så feilet probe må få riktig label i feil-loggen.
  assert.match(src, /"StorefrontHealthCheck"/);
});

nodeTest("notifications.ts inneholder storefront_down som kritisk type", () => {
  const src = readFileSync(path.join(ROOT, "server/notifications.ts"), "utf8");
  assert.match(src, /\| "storefront_down"/);
  assert.match(src, /CRITICAL_TYPES.*storefront_down/s);
});

nodeTest("sidebar-counts eksponerer storefront-deploy-teller på matrixcore-hub", () => {
  const src = readFileSync(path.join(ROOT, "server/routes/sidebar-counts.ts"), "utf8");
  assert.match(src, /"storefront-deploy":\s*storefrontDown/);
  assert.match(src, /storefrontDown/);
});

// --- Atferds-tester (krever DB) ------------------------------------------

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;

function dbTest(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

interface FakeServer {
  url: string;
  close: () => Promise<void>;
  setResponder: (fn: (path: string) => { status: number; body?: unknown }) => void;
}

async function startFakeStorefront(): Promise<FakeServer> {
  let responder: (path: string) => { status: number; body?: unknown } = () => ({
    status: 500,
    body: { error: "no responder set" },
  });
  const server: Server = createServer((req, res) => {
    const out = responder(req.url ?? "/");
    res.statusCode = out.status;
    res.setHeader("Content-Type", "application/json");
    res.end(out.body == null ? "" : JSON.stringify(out.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
    setResponder: (fn) => {
      responder = fn;
    },
  };
}

dbTest("processStorefrontHealthCheck — feilet probe inkrementerer teller, terskel skaper varsel, recovery nullstiller", async () => {
  const fake = await startFakeStorefront();
  const prevUrl = process.env.STOREFRONT_PUBLIC_URL;
  const prevInterval = process.env.STOREFRONT_HEALTH_INTERVAL_MIN;
  const prevThreshold = process.env.STOREFRONT_HEALTH_FAILURE_THRESHOLD;
  const prevEnabled = process.env.STOREFRONT_HEALTH_ENABLED;
  try {
    process.env.STOREFRONT_PUBLIC_URL = fake.url;
    // Sett intern intervall-guard til 0 så vi ikke trenger å vente.
    process.env.STOREFRONT_HEALTH_INTERVAL_MIN = "1";
    process.env.STOREFRONT_HEALTH_FAILURE_THRESHOLD = "2";
    process.env.STOREFRONT_HEALTH_ENABLED = "1";

    const {
      processStorefrontHealthCheck,
      _resetStorefrontHealthCheckTickTracker,
    } = await import("./storefront-health-check");
    const { SYSTEM_SETTING_KEYS, EMPTY_STOREFRONT_DEPLOY_CONFIG } = await import("@shared/schema");
    const { getSystemSetting, setSystemSetting } = await import("../storage/fronts");

    // Nullstill state slik at testen er reproduserbar (i tilfelle en
    // tidligere kjøring etterlot health-blob i DB).
    await setSystemSetting(
      SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG,
      { ...EMPTY_STOREFRONT_DEPLOY_CONFIG, frontSlug: "test-health" },
    );

    // Probe 1 — fail (HTTP 500). consecutiveFailures = 1, ingen alert.
    fake.setResponder(() => ({ status: 500, body: { ok: false } }));
    _resetStorefrontHealthCheckTickTracker();
    await processStorefrontHealthCheck();
    let cfg = (await getSystemSetting<any>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG))!;
    assert.equal(cfg.health.consecutiveFailures, 1);
    assert.equal(cfg.health.lastProbeOk, false);
    assert.equal(cfg.health.lastAlertAt, null, "ikke alert før terskel");

    // Probe 2 — fail. consecutiveFailures = 2 = threshold, alert opprettes.
    _resetStorefrontHealthCheckTickTracker();
    await processStorefrontHealthCheck();
    cfg = (await getSystemSetting<any>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG))!;
    assert.equal(cfg.health.consecutiveFailures, 2);
    assert.ok(cfg.health.lastAlertAt, "lastAlertAt må være satt etter terskel-kryss");

    // Probe 3 — recovery (HTTP 200). consecutiveFailures = 0, lastAlertAt nullstilles.
    fake.setResponder(() => ({ status: 200, body: { ok: true } }));
    _resetStorefrontHealthCheckTickTracker();
    await processStorefrontHealthCheck();
    cfg = (await getSystemSetting<any>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG))!;
    assert.equal(cfg.health.consecutiveFailures, 0);
    assert.equal(cfg.health.lastProbeOk, true);
    assert.equal(cfg.health.lastAlertAt, null);
    assert.ok(cfg.health.lastSuccessAt, "lastSuccessAt må settes ved OK-probe");
  } finally {
    await fake.close();
    process.env.STOREFRONT_PUBLIC_URL = prevUrl;
    process.env.STOREFRONT_HEALTH_INTERVAL_MIN = prevInterval;
    process.env.STOREFRONT_HEALTH_FAILURE_THRESHOLD = prevThreshold;
    process.env.STOREFRONT_HEALTH_ENABLED = prevEnabled;
  }
});

dbTest("processStorefrontHealthCheck — disabled via env hopper over uten å skrive state", async () => {
  const prevUrl = process.env.STOREFRONT_PUBLIC_URL;
  const prevEnabled = process.env.STOREFRONT_HEALTH_ENABLED;
  try {
    process.env.STOREFRONT_PUBLIC_URL = "http://127.0.0.1:1"; // ville feile hvis vi probet
    process.env.STOREFRONT_HEALTH_ENABLED = "false";

    const {
      processStorefrontHealthCheck,
      _resetStorefrontHealthCheckTickTracker,
    } = await import("./storefront-health-check");
    const { SYSTEM_SETTING_KEYS, EMPTY_STOREFRONT_DEPLOY_CONFIG } = await import("@shared/schema");
    const { getSystemSetting, setSystemSetting } = await import("../storage/fronts");

    const seed = {
      ...EMPTY_STOREFRONT_DEPLOY_CONFIG,
      frontSlug: "test-disabled",
      health: {
        enabled: true,
        intervalMinutes: 5,
        failureThreshold: 3,
        consecutiveFailures: 99,
        lastProbeAt: null,
        lastProbeOk: null,
        lastProbeStatus: null,
        lastProbeError: null,
        lastProbeUrl: null,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastAlertAt: null,
        escalationContacts: [],
      },
    };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, seed);

    _resetStorefrontHealthCheckTickTracker();
    await processStorefrontHealthCheck();
    const cfg = (await getSystemSetting<any>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG))!;
    // Ingen probe = ingen oppdatering, telleren skal stå urørt.
    assert.equal(cfg.health.consecutiveFailures, 99);
    assert.equal(cfg.health.lastProbeAt, null);
  } finally {
    process.env.STOREFRONT_PUBLIC_URL = prevUrl;
    process.env.STOREFRONT_HEALTH_ENABLED = prevEnabled;
  }
});
