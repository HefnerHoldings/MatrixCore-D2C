// Task #3111 — Tester for nattlig RLS-dry-run-jobben.
//
// Vi unngår å treffe ekte shell / driftsko-DB ved å injisere stubs via
// `__setSpawnForTesting` / `__setDispatcherForTesting`. To nivåer:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben, og
//      "RlsNightlyDryRun" står i daily-tasks-listen.
//   2. Atferd: gate-vakten (enabled + db-url + shadow-pattern),
//      dispatch-trigger ved exit != 0, og pruning av gamle rapporter.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync, mkdirSync, writeFileSync, statSync, utimesSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import {
  processRlsNightlyDryRun,
  __setSpawnForTesting,
  __setDispatcherForTesting,
  __resetForTesting,
} from "./rls-nightly-dry-run";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring-tester ---------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processRlsNightlyDryRun i runDailyTasks", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /await import\("\.\/rls-nightly-dry-run"\)\)\.processRlsNightlyDryRun\(\)|processRlsNightlyDryRun\b[\s\S]{0,200}rls-nightly-dry-run/,
    "scheduler/index.ts må importere og kalle processRlsNightlyDryRun",
  );
});

nodeTest("scheduler-listen registrerer RlsNightlyDryRun i daily tasks-listen", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /"RlsNightlyDryRun"/);
});

nodeTest("AlertKind rls_dry_run_failed er registrert i ALERT_KINDS", () => {
  const src = readFileSync(path.join(ROOT, "server/services/notifications/driftsko-alerts.ts"), "utf8");
  assert.match(src, /"rls_dry_run_failed"/);
  assert.match(src, /rls_dry_run_failed:\s*"Nattlig RLS-dry-run feilet"/);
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

nodeTest("hopper over når RLS_NIGHTLY_DRY_RUN_ENABLED er false", async () => {
  __resetForTesting();
  const result = await withEnv(
    { RLS_NIGHTLY_DRY_RUN_ENABLED: "false", RLS_NIGHTLY_DRY_RUN_DB_URL: undefined },
    () => processRlsNightlyDryRun(),
  );
  assert.equal(result.status, "skipped");
});

nodeTest("hopper over når DB-URL mangler", async () => {
  __resetForTesting();
  const result = await withEnv(
    { RLS_NIGHTLY_DRY_RUN_ENABLED: "true", RLS_NIGHTLY_DRY_RUN_DB_URL: undefined },
    () => processRlsNightlyDryRun(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /DB_URL/);
});

nodeTest("nekter å kjøre mot DB-navn som ikke ser ut som shadow", async () => {
  __resetForTesting();
  const result = await withEnv(
    {
      RLS_NIGHTLY_DRY_RUN_ENABLED: "true",
      RLS_NIGHTLY_DRY_RUN_DB_URL: "postgresql://localhost/matrixcore_prod",
    },
    () => processRlsNightlyDryRun(),
  );
  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /shadow/);
});

nodeTest("dispatcher drift-varsel når dry-run-skriptet feiler", async () => {
  __resetForTesting();
  const tmpDir = path.join(os.tmpdir(), `rls-dry-run-test-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  // Pre-skap en rapport-fil som "siste rapport".
  const reportPath = path.join(tmpDir, "report-20260523T000000Z.txt");
  writeFileSync(reportPath, "# RLS dry-run rapport\nGlemt-scope-kandidater:\n  • server/routes/foo.ts\n");

  let spawned: Array<{ cmd: string; args: string[] }> = [];
  __setSpawnForTesting(async (cmd, args) => {
    spawned.push({ cmd, args });
    // Returner exit 1 for rls-dry-run-skriptet.
    return { code: 1, stdout: "", stderr: "" };
  });
  const dispatchCalls: Array<Record<string, unknown>> = [];
  __setDispatcherForTesting(async (params) => {
    dispatchCalls.push(params as unknown as Record<string, unknown>);
    return { status: "sent", channels: ["email"], errors: [] };
  });

  try {
    const result = await withEnv(
      {
        RLS_NIGHTLY_DRY_RUN_ENABLED: "true",
        RLS_NIGHTLY_DRY_RUN_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
        RLS_NIGHTLY_DRY_RUN_REPORT_DIR: tmpDir,
        RLS_NIGHTLY_DRY_RUN_REFRESH_CMD: undefined,
      },
      () => processRlsNightlyDryRun(),
    );
    assert.equal(result.status, "failed");
    assert.equal(result.exitCode, 1);
    assert.equal(spawned.length, 1, "skal kjøre kun dry-run-skriptet når refresh-cmd mangler");
    assert.equal(spawned[0]!.args[0], "scripts/rls-dry-run.sh");
    assert.equal(dispatchCalls.length, 1, "skal dispatche nøyaktig én alarm");
    const alert = dispatchCalls[0]!;
    assert.equal(alert.kind, "rls_dry_run_failed");
    assert.match(String(alert.entityKey), /^nightly\|\d{4}-\d{2}-\d{2}$/);
    assert.match(String(alert.message), /Glemt-scope-kandidater/);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("dispatcher INGEN alarm når dry-run grønn (exit 0)", async () => {
  __resetForTesting();
  const tmpDir = path.join(os.tmpdir(), `rls-dry-run-test-ok-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });

  __setSpawnForTesting(async () => ({ code: 0, stdout: "ok", stderr: "" }));
  const dispatchCalls: number[] = [];
  __setDispatcherForTesting(async () => {
    dispatchCalls.push(1);
    return { status: "sent", channels: [], errors: [] };
  });

  try {
    const result = await withEnv(
      {
        RLS_NIGHTLY_DRY_RUN_ENABLED: "true",
        RLS_NIGHTLY_DRY_RUN_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
        RLS_NIGHTLY_DRY_RUN_REPORT_DIR: tmpDir,
        RLS_NIGHTLY_DRY_RUN_REFRESH_CMD: undefined,
      },
      () => processRlsNightlyDryRun(),
    );
    assert.equal(result.status, "ok");
    assert.equal(dispatchCalls.length, 0);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("pruner rapport-filer eldre enn 7 dager", async () => {
  __resetForTesting();
  const tmpDir = path.join(os.tmpdir(), `rls-dry-run-prune-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });

  // En gammel og en fersk fil.
  const oldFile = path.join(tmpDir, "report-old.txt");
  const newFile = path.join(tmpDir, "report-new.txt");
  writeFileSync(oldFile, "old");
  writeFileSync(newFile, "new");
  const tenDaysAgo = (Date.now() - 10 * 24 * 60 * 60 * 1000) / 1000;
  utimesSync(oldFile, tenDaysAgo, tenDaysAgo);

  __setSpawnForTesting(async () => ({ code: 0, stdout: "", stderr: "" }));
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));

  try {
    const result = await withEnv(
      {
        RLS_NIGHTLY_DRY_RUN_ENABLED: "true",
        RLS_NIGHTLY_DRY_RUN_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
        RLS_NIGHTLY_DRY_RUN_REPORT_DIR: tmpDir,
        RLS_NIGHTLY_DRY_RUN_REFRESH_CMD: undefined,
      },
      () => processRlsNightlyDryRun(),
    );
    assert.equal(result.status, "ok");
    assert.equal(result.prunedReports, 1, "gammel fil skal pruning-es");
    assert.equal(existsSync(oldFile), false, "gammel fil skal være slettet");
    assert.equal(existsSync(newFile), true, "fersk fil skal beholdes");
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

nodeTest("kjører valgfri refresh-cmd før dry-run-skriptet", async () => {
  __resetForTesting();
  const tmpDir = path.join(os.tmpdir(), `rls-dry-run-refresh-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });

  const spawned: string[] = [];
  __setSpawnForTesting(async (cmd, args) => {
    spawned.push(args.join(" "));
    return { code: 0, stdout: "", stderr: "" };
  });
  __setDispatcherForTesting(async () => ({ status: "sent", channels: [], errors: [] }));

  try {
    const result = await withEnv(
      {
        RLS_NIGHTLY_DRY_RUN_ENABLED: "true",
        RLS_NIGHTLY_DRY_RUN_DB_URL: "postgresql://localhost/matrixcore_rls_shadow",
        RLS_NIGHTLY_DRY_RUN_REPORT_DIR: tmpDir,
        RLS_NIGHTLY_DRY_RUN_REFRESH_CMD: "echo refreshing",
      },
      () => processRlsNightlyDryRun(),
    );
    assert.equal(result.status, "ok");
    assert.equal(spawned.length, 2, "skal kjøre refresh-cmd OG dry-run");
    assert.match(spawned[0]!, /-c echo refreshing/);
    assert.match(spawned[1]!, /scripts\/rls-dry-run\.sh/);
  } finally {
    __resetForTesting();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
