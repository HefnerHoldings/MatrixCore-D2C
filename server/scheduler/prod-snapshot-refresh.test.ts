// Task #3116 — Tester for daglig prod-snapshot-jobben.
//
// Vi unngår å treffe ekte pg_dump eller driftsko-DB ved å injisere stubs
// via `__setSpawnForTesting` / `__setDispatcherForTesting` / `__setClockForTesting`.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import {
  processProdSnapshotRefresh,
  __setSpawnForTesting,
  __setDispatcherForTesting,
  __setClockForTesting,
  __resetForTesting,
} from "./prod-snapshot-refresh";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring-tester ---------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processProdSnapshotRefresh i runDailyTasks", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /await import\("\.\/prod-snapshot-refresh"\)\)\.processProdSnapshotRefresh\(\)|processProdSnapshotRefresh\b[\s\S]{0,200}prod-snapshot-refresh/,
    "scheduler/index.ts må importere og kalle processProdSnapshotRefresh",
  );
});

nodeTest("scheduler-listen registrerer ProdSnapshotRefresh i daily tasks-listen", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /"ProdSnapshotRefresh"/);
});

nodeTest("processRlsNightlyDryRun kaller processProdSnapshotRefresh før refresh-cmd", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/rls-nightly-dry-run.ts"), "utf8");
  assert.match(src, /processProdSnapshotRefresh\s*\(/, "dry-run må kalle snapshot inline for ordering");
});

nodeTest("AlertKind prod_snapshot_failed er registrert i ALERT_KINDS", () => {
  const src = readFileSync(path.join(ROOT, "server/services/notifications/driftsko-alerts.ts"), "utf8");
  assert.match(src, /"prod_snapshot_failed"/);
  assert.match(src, /prod_snapshot_failed:\s*"Prod-snapshot feilet to dager på rad"/);
});

nodeTest("refresh-shadow-from-snapshot.sh finnes og er kjørbar", () => {
  const scriptPath = path.join(ROOT, "scripts/refresh-shadow-from-snapshot.sh");
  assert.ok(existsSync(scriptPath));
  const content = readFileSync(scriptPath, "utf8");
  assert.match(content, /pg_restore/);
  // Må peke på pointer-filen snapshot-jobben skriver.
  assert.match(content, /latest\.path/);
});

// --- Atferds-tester --------------------------------------------------------

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(overrides)) prev[k] = process.env[k];
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

function freshTmpDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

nodeTest("hopper over når PROD_SNAPSHOT_ENABLED er false", async () => {
  __resetForTesting();
  const result = await withEnv(
    { PROD_SNAPSHOT_ENABLED: "false", PROD_SNAPSHOT_SOURCE_DB_URL: undefined },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
});

nodeTest("hopper over når source-URL mangler", async () => {
  __resetForTesting();
  const result = await withEnv(
    { PROD_SNAPSHOT_ENABLED: "true", PROD_SNAPSHOT_SOURCE_DB_URL: undefined },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /SOURCE_DB_URL/);
});

nodeTest("nekter å dumpe DB-navn som ser ut som shadow/test", async () => {
  __resetForTesting();
  const result = await withEnv(
    {
      PROD_SNAPSHOT_ENABLED: "true",
      PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
    },
    () => processProdSnapshotRefresh(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /shadow/);
});

nodeTest("kjører pg_dump med custom-format, exclude-table-data og latest-pointer", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-ok");

  let spawnedCmd = "";
  let spawnedArgs: string[] = [];
  __setSpawnForTesting(async (cmd, args) => {
    spawnedCmd = cmd;
    spawnedArgs = args;
    // Simuler at pg_dump skrev en ekte fil.
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) {
      writeFileSync(fileArg.slice("--file=".length), "PGDMP-fake-dump");
    }
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_EXCLUDE_TABLE_DATA: "connector_secrets,api_tokens",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    assert.equal(spawnedCmd, "pg_dump");
    assert.ok(spawnedArgs.includes("--format=custom"));
    assert.ok(spawnedArgs.includes("--exclude-table-data=connector_secrets"));
    assert.ok(spawnedArgs.includes("--exclude-table-data=api_tokens"));
    assert.ok(spawnedArgs.some((a) => a.startsWith("--file=") && a.includes("snapshot-")));
    // Latest-pointer skal peke på den nye dumpen.
    const pointer = readFileSync(path.join(tmpDir, "latest.path"), "utf8").trim();
    assert.ok(pointer.includes("snapshot-"));
    assert.equal(existsSync(pointer), true);
    // State.json skal nullstille consecutiveFailures.
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(state.lastSuccessPath, pointer);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("idempotent — andre kall samme UTC-dag returnerer already_done uten å re-dumpe", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-idem");

  let spawnCount = 0;
  __setSpawnForTesting(async (_cmd, args) => {
    spawnCount += 1;
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "x");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T05:00:00Z") });

  try {
    const env = {
      PROD_SNAPSHOT_ENABLED: "true",
      PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
      PROD_SNAPSHOT_DEST_DIR: tmpDir,
    };
    const first = await withEnv(env, () => processProdSnapshotRefresh());
    const second = await withEnv(env, () => processProdSnapshotRefresh());
    assert.equal(first.status, "ok");
    assert.equal(second.status, "already_done");
    assert.equal(spawnCount, 1, "andre kall samme dag skal IKKE re-spawne pg_dump");
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("teller consecutiveFailures, INGEN alarm ved første feil", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-fail1");

  __setSpawnForTesting(async () => ({ code: 1, stdout: "", stderr: "kunne ikke koble til" }));
  const dispatchCalls: number[] = [];
  __setDispatcherForTesting(async () => {
    dispatchCalls.push(1);
    return { status: "sent", channels: [], errors: [] };
  });
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "failed");
    assert.equal(result.consecutiveFailures, 1);
    assert.equal(dispatchCalls.length, 0, "ingen alarm ved 1. feil — først ved 2. dag");
    const state = JSON.parse(readFileSync(path.join(tmpDir, "state.json"), "utf8"));
    assert.equal(state.consecutiveFailures, 1);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("dispatcher prod_snapshot_failed når feiler to dager på rad", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-fail2");

  // Seed state med 1 tidligere feil.
  writeFileSync(
    path.join(tmpDir, "state.json"),
    JSON.stringify({
      lastSuccessAt: null,
      lastSuccessPath: null,
      lastSuccessBytes: null,
      lastFailureAt: "2026-05-22T03:00:00Z",
      lastFailureMessage: "pg_dump exit 1",
      consecutiveFailures: 1,
    }),
  );

  __setSpawnForTesting(async () => ({ code: 1, stdout: "", stderr: "host unreachable" }));
  const dispatchCalls: Array<Record<string, unknown>> = [];
  __setDispatcherForTesting(async (params) => {
    dispatchCalls.push(params as unknown as Record<string, unknown>);
    return { status: "sent", channels: ["email"], errors: [] };
  });
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "failed");
    assert.equal(result.consecutiveFailures, 2);
    assert.equal(dispatchCalls.length, 1, "skal dispatche nøyaktig én alarm ved 2 feil på rad");
    const alert = dispatchCalls[0]!;
    assert.equal(alert.kind, "prod_snapshot_failed");
    assert.match(String(alert.entityKey), /^prod-snapshot\|\d{4}-\d{2}-\d{2}$/);
    assert.match(String(alert.message), /2 dager på rad/);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("pruner gamle snapshot-er — beholder retention-count nyeste", async () => {
  __resetForTesting();
  const tmpDir = freshTmpDir("prod-snap-prune");

  // Pre-skap 5 eksisterende snapshots — lex sortable timestamps.
  for (const ts of ["20260518T000000Z", "20260519T000000Z", "20260520T000000Z", "20260521T000000Z", "20260522T000000Z"]) {
    writeFileSync(path.join(tmpDir, `snapshot-${ts}.dump`), "old");
  }

  __setSpawnForTesting(async (_cmd, args) => {
    const fileArg = args.find((a) => a.startsWith("--file="));
    if (fileArg) writeFileSync(fileArg.slice("--file=".length), "new");
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));
  __setClockForTesting({ now: () => new Date("2026-05-23T03:00:00Z") });

  try {
    const result = await withEnv(
      {
        PROD_SNAPSHOT_ENABLED: "true",
        PROD_SNAPSHOT_SOURCE_DB_URL: "postgresql://prod-host/matrixcore_prod",
        PROD_SNAPSHOT_DEST_DIR: tmpDir,
        PROD_SNAPSHOT_RETENTION_COUNT: "3",
      },
      () => processProdSnapshotRefresh(),
    );
    assert.equal(result.status, "ok");
    // Etter prune: 3 nyeste + den nye = 3. (Vi har 6 totalt, beholder 3.)
    assert.equal(result.prunedSnapshots, 3);
    assert.equal(existsSync(path.join(tmpDir, "snapshot-20260518T000000Z.dump")), false);
    assert.equal(existsSync(path.join(tmpDir, "snapshot-20260522T000000Z.dump")), true);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
