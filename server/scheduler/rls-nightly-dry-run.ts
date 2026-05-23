// Task #3111 — Nattlig automatisert RLS-dry-run mot shadow-DB.
//
// `scripts/rls-dry-run.sh` (Task #3099) kjører hele test-suiten med
// `RLS_ENFORCED=true` slik at Postgres `FORCE ROW LEVEL SECURITY` blir
// håndhevet på `orders`, `customers`, `communication_logs`, `audit_logs`
// og `dsar_requests`. Tester som krasjer eller får 0 rader avslører at
// en rute glemte å pakke queryen i `withTenantScope(...)`.
//
// I dag kjøres skriptet manuelt før deploy. Det betyr at en ny rute
// uten scope kan slippe inn i mainline og først oppdages dagen før
// noen tenker på å trykke knappen. Denne jobben automatiserer det:
//
//   1) Refresh-er shadow-DB-en fra siste prod-snapshot (valgfri ekstern
//      kommando — for eksempel `pg_restore` mot en cron-dumpet snapshot).
//   2) Kjører `scripts/rls-dry-run.sh` mot shadow-DB-en.
//   3) Hvis exit != 0, sender et drift-varsel (kind `rls_dry_run_failed`)
//      via den eksisterende driftsko-rigg-en. Dedup pr. døgn så samme
//      regresjon ikke fyrer hver natt før den er fikset.
//   4) Pruner rapport-filer i `.local/rls-dry-run/` eldre enn 7 dager
//      (CI-artefakt-vinduet i acceptance-kriteriet).
//
// Sikkerhets-/kost-vurderinger:
//   - Default OFF. Aktiveres med `RLS_NIGHTLY_DRY_RUN_ENABLED=true`.
//   - `RLS_NIGHTLY_DRY_RUN_DB_URL` MÅ peke på en shadow-/test-DB —
//     `scripts/rls-dry-run.sh` har en egen guard som nekter alt annet,
//     men vi verifiserer også her for å feile raskt med klar logg.
//   - `RLS_NIGHTLY_DRY_RUN_REFRESH_CMD` er valgfri. Når satt kjøres den
//     før selve dry-run-en (typisk `pg_restore` fra siste prod-dump).
//     Tom = ingen refresh, vi kjører bare dry-run mot eksisterende
//     shadow-state.

import { spawn } from "node:child_process";
import { promises as fsp } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";
import { dispatchAdHocAlert } from "../services/notifications/driftsko-alerts";
import { processProdSnapshotRefresh } from "./prod-snapshot-refresh";

const TAG = "RlsNightlyDryRun";

const SHADOW_DB_NAME_PATTERN = /(shadow|dryrun|dry_run|test|_test|ci|vitest)/i;
const REPORT_DIR_DEFAULT = path.resolve(process.cwd(), ".local/rls-dry-run");
const REPORT_RETENTION_DAYS = 7;
const DEFAULT_TIMEOUT_MS = Number(
  process.env.RLS_NIGHTLY_DRY_RUN_TIMEOUT_MS ?? `${60 * 60 * 1000}`,
);

export interface RlsNightlyDryRunResult {
  status: "skipped" | "ok" | "failed";
  reason?: string;
  exitCode?: number;
  reportPath?: string | null;
  prunedReports?: number;
  alertStatus?: string;
}

interface SpawnLike {
  (cmd: string, args: string[], opts: { env: NodeJS.ProcessEnv; cwd: string; timeoutMs: number }):
    Promise<{ code: number; stdout: string; stderr: string }>;
}

const defaultSpawn: SpawnLike = async (cmd, args, { env, cwd, timeoutMs }) => {
  return await new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill("SIGKILL"); } catch {}
    }, timeoutMs);
    child.stdout.on("data", (b) => { stdout += b.toString(); });
    child.stderr.on("data", (b) => { stderr += b.toString(); });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({ code: 124, stdout, stderr: stderr + "\n[rls-nightly] Timeout — sendte SIGKILL." });
        return;
      }
      resolve({ code: typeof code === "number" ? code : 1, stdout, stderr });
    });
  });
};

// Test-only injection — la testen overstyre child_process-spawn og
// alert-dispatcher uten å treffe ekte shell eller utsende e-post/SMS.
let spawnImpl: SpawnLike = defaultSpawn;
let dispatcher: typeof dispatchAdHocAlert = dispatchAdHocAlert;

export function __setSpawnForTesting(next: SpawnLike): SpawnLike {
  const prev = spawnImpl;
  spawnImpl = next;
  return prev;
}
export function __setDispatcherForTesting(next: typeof dispatchAdHocAlert): typeof dispatchAdHocAlert {
  const prev = dispatcher;
  dispatcher = next;
  return prev;
}
export function __resetForTesting(): void {
  spawnImpl = defaultSpawn;
  dispatcher = dispatchAdHocAlert;
}

function extractDbName(url: string): string | null {
  try {
    const m = /^[^?]*\/([^/?]+)(\?.*)?$/.exec(url);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

async function pruneOldReports(reportDir: string, retentionDays: number): Promise<number> {
  if (!existsSync(reportDir)) return 0;
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let pruned = 0;
  const entries = await fsp.readdir(reportDir);
  for (const name of entries) {
    const full = path.join(reportDir, name);
    try {
      const stat = await fsp.stat(full);
      if (!stat.isFile()) continue;
      if (stat.mtimeMs < cutoff) {
        await fsp.unlink(full);
        pruned += 1;
      }
    } catch (err) {
      logger.warn(TAG, "Klarte ikke prune rapport-fil", { file: full, error: String(err) });
    }
  }
  return pruned;
}

async function pickLatestReportPath(reportDir: string): Promise<string | null> {
  if (!existsSync(reportDir)) return null;
  const entries = await fsp.readdir(reportDir);
  const reports = entries.filter((n) => n.startsWith("report-") && n.endsWith(".txt"));
  if (reports.length === 0) return null;
  reports.sort();
  return path.join(reportDir, reports[reports.length - 1]!);
}

async function readReportTail(reportPath: string | null, maxChars = 4000): Promise<string> {
  if (!reportPath || !existsSync(reportPath)) return "(ingen rapport-fil funnet)";
  try {
    const content = await fsp.readFile(reportPath, "utf8");
    if (content.length <= maxChars) return content;
    return "... (truncated) ...\n" + content.slice(-maxChars);
  } catch (err) {
    return `(klarte ikke lese rapport: ${String(err)})`;
  }
}

/**
 * Hoved-entrypoint. Kjøres fra `runDailyTasks` i `server/scheduler/index.ts`.
 * Returnerer alltid — kaster aldri — så en feil i denne jobben aldri kan
 * ta ned hele daily-passet.
 */
export async function processRlsNightlyDryRun(): Promise<RlsNightlyDryRunResult> {
  const enabled = String(process.env.RLS_NIGHTLY_DRY_RUN_ENABLED ?? "").toLowerCase() === "true";
  if (!enabled) {
    return { status: "skipped", reason: "RLS_NIGHTLY_DRY_RUN_ENABLED!=true" };
  }

  const shadowUrl = process.env.RLS_NIGHTLY_DRY_RUN_DB_URL?.trim();
  if (!shadowUrl) {
    logger.warn(TAG, "RLS_NIGHTLY_DRY_RUN_ENABLED=true men RLS_NIGHTLY_DRY_RUN_DB_URL mangler — hopper over");
    return { status: "skipped", reason: "RLS_NIGHTLY_DRY_RUN_DB_URL missing" };
  }

  const dbName = extractDbName(shadowUrl);
  if (!dbName || !SHADOW_DB_NAME_PATTERN.test(dbName)) {
    logger.error(TAG, "Avbryter — DB-navnet ser ikke ut som shadow/test", { dbName });
    return { status: "skipped", reason: `DB '${dbName ?? "?"}' er ikke en shadow-/test-DB` };
  }

  const reportDir = process.env.RLS_NIGHTLY_DRY_RUN_REPORT_DIR?.trim() || REPORT_DIR_DEFAULT;
  await fsp.mkdir(reportDir, { recursive: true }).catch(() => undefined);

  // 0) Task #3116 — Sørg for at vi har en frisk prod-snapshot FØR vi
  //    refresh-er shadow-DB-en fra den. Snapshot-jobben er idempotent
  //    pr. UTC-døgn (returnerer `already_done` hvis runDailyTasks
  //    allerede kjørte den i parallell), så det er trygt å kalle her
  //    også for å garantere ordering uavhengig av scheduler-rekkefølgen.
  //    Default OFF — hvis PROD_SNAPSHOT_ENABLED ikke er satt får vi
  //    `skipped` og fortsetter mot eksisterende snapshot/shadow-state.
  try {
    const snap = await processProdSnapshotRefresh();
    if (snap.status === "failed") {
      logger.warn(TAG, "Prod-snapshot feilet — refresh-cmd vil bruke forrige snapshot", {
        consecutiveFailures: snap.consecutiveFailures,
      });
    } else {
      logger.info(TAG, "Prod-snapshot OK før refresh-cmd", { status: snap.status });
    }
  } catch (err) {
    logger.error(TAG, "processProdSnapshotRefresh kastet", { error: String(err) });
  }

  // 1) Optional shadow-DB refresh.
  const refreshCmd = process.env.RLS_NIGHTLY_DRY_RUN_REFRESH_CMD?.trim();
  if (refreshCmd) {
    logger.info(TAG, "Refresh-er shadow-DB fra siste snapshot");
    try {
      const refresh = await spawnImpl("bash", ["-c", refreshCmd], {
        env: { ...process.env, DATABASE_URL: shadowUrl },
        cwd: process.cwd(),
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });
      if (refresh.code !== 0) {
        logger.error(TAG, "Shadow-DB-refresh feilet — kjører dry-run mot eksisterende state", {
          exitCode: refresh.code,
          stderr: refresh.stderr.slice(-1000),
        });
        // Ikke abort — gammel shadow-state er bedre enn ingen dry-run.
      }
    } catch (err) {
      logger.error(TAG, "Shadow-DB-refresh kastet", { error: String(err) });
    }
  }

  // 2) Kjør selve dry-run-skriptet.
  logger.info(TAG, "Kjører scripts/rls-dry-run.sh mot shadow-DB", { dbName });
  let exitCode = 1;
  let stdout = "";
  let stderr = "";
  try {
    const run = await spawnImpl("bash", ["scripts/rls-dry-run.sh"], {
      env: {
        ...process.env,
        DATABASE_URL: shadowUrl,
        RLS_DRY_RUN_REPORT_DIR: reportDir,
      },
      cwd: process.cwd(),
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    exitCode = run.code;
    stdout = run.stdout;
    stderr = run.stderr;
  } catch (err) {
    logger.error(TAG, "Klarte ikke å spawne dry-run-skriptet", { error: String(err) });
    exitCode = 1;
    stderr = String(err);
  }

  // 3) Plukk siste rapport (skriptet skriver `report-<ts>.txt`).
  const reportPath = await pickLatestReportPath(reportDir);

  // 4) Prune gamle rapporter (7 dagers retensjon).
  const prunedReports = await pruneOldReports(reportDir, REPORT_RETENTION_DAYS).catch((err) => {
    logger.warn(TAG, "Pruning feilet", { error: String(err) });
    return 0;
  });

  // 5) Hvis feilet — dispatch drift-varsel. Dedup pr. døgn via entityKey.
  if (exitCode === 0) {
    logger.info(TAG, "Dry-run grønn", { reportPath, prunedReports });
    return { status: "ok", exitCode, reportPath, prunedReports };
  }

  logger.error(TAG, "Dry-run RØD — sender drift-varsel", {
    exitCode,
    reportPath,
    stderrTail: stderr.slice(-1000),
    stdoutTail: stdout.slice(-500),
  });

  const reportTail = await readReportTail(reportPath);
  const todayKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD → ett varsel pr. døgn
  let alertStatus = "skipped";
  try {
    const alert = await dispatcher({
      kind: "rls_dry_run_failed",
      entityKey: `nightly|${todayKey}`,
      title: `Nattlig RLS-dry-run feilet (exit ${exitCode})`,
      message:
        `scripts/rls-dry-run.sh feilet mot shadow-DB '${dbName}' (exit ${exitCode}).\n` +
        `Dette betyr at en eller flere ruter sannsynligvis glemmer withTenantScope(), ` +
        `eller at en INSERT/UPDATE setter feil tenant_id (WITH CHECK).\n\n` +
        `Rapport: ${reportPath ?? "(ingen)"}\n\n--- Rapport-utdrag ---\n${reportTail}`,
      link: "/admin/_shell/driftsko",
    });
    alertStatus = alert.status;
  } catch (err) {
    logger.error(TAG, "Klarte ikke dispatche alarm", { error: String(err) });
    alertStatus = "failed";
  }

  return { status: "failed", exitCode, reportPath, prunedReports, alertStatus };
}
