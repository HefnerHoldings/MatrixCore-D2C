// Task #3116 — Daglig dump av prod-DB til en trygt-lagret snapshot som den
// nattlige RLS-dry-run-jobben (#3111) kan restore-e inn i shadow-DB-en.
//
// Bakgrunn: `processRlsNightlyDryRun` har allerede en valgfri
// `RLS_NIGHTLY_DRY_RUN_REFRESH_CMD`-hekt som typisk kjører `pg_restore`
// mot en eksisterende dump-fil. Men selve dumpen ble inntil nå laget
// manuelt — så hvis noen glemte å oppdatere dump-en havnet dry-run-en i
// stadig mer utdatert tilstand, og glemt-scope-regresjoner som først
// treffer nye tabeller (lagt til etter siste manuelle dump) ble usynlige.
//
// Denne jobben automatiserer produksjonen av dump-en:
//
//   1) Kjører `pg_dump` mot `PROD_SNAPSHOT_SOURCE_DB_URL` (custom-format,
//      komprimert) til `<dest-dir>/snapshot-<UTC-timestamp>.dump`.
//      `--exclude-table-data` brukes på en konfigurerbar liste av
//      sensitive tabeller (default: token-/passord-/webhook-secret-
//      tabeller) slik at hemmeligheter aldri forlater prod.
//   2) Skriver dumpens sti til `<dest-dir>/latest.path` (en pointer-fil
//      som refresh-skriptet leser). Vi unngår symlinks fordi noen
//      object-storage-mount-er ikke støtter dem.
//   3) Pruner gamle snapshot-er — beholder `PROD_SNAPSHOT_RETENTION_COUNT`
//      nyeste (default 7) og sletter resten så disken ikke fyller seg.
//   4) Oppdaterer `<dest-dir>/state.json` med
//      `lastSuccessAt`/`consecutiveFailures`. Når
//      `consecutiveFailures >= 2` dispatch-er vi `prod_snapshot_failed`
//      drift-varsel (dedup pr. døgn) så drift får beskjed FØR dry-run-en
//      slutter å se nye tabeller.
//
// Sikkerhets-/kost-vurderinger:
//   - Default OFF. Aktiveres med `PROD_SNAPSHOT_ENABLED=true`.
//   - `PROD_SNAPSHOT_SOURCE_DB_URL` MÅ peke på en prod-/staging-DB.
//     Vi nekter eksplisitt å dumpe DB-er som matcher shadow/dryrun/test-
//     mønstrene — det ville bare lage tom-dump av shadow-en og overskrive
//     den ekte prod-snapshot-en.
//   - Idempotent pr. døgn: hvis `state.json` viser `lastSuccessAt` innen
//     samme UTC-dag returnerer vi `already_done` uten å re-dumpe. Det
//     lar `processRlsNightlyDryRun` kalle oss inline (for ordering)
//     uten å dobbel-dumpe når runDailyTasks også har oss i parallell-
//     batchen.
//   - PII-maskering: hemmeligheter ekskluderes ved dump-tid via
//     `--exclude-table-data`. Restore-side (i `scripts/refresh-shadow-
//     from-snapshot.sh`) kan kjøre `PROD_SNAPSHOT_MASK_SQL` for
//     ytterligere felt-nivå maskering (kunde-emails, telefon, etc.)
//     ihht. runbook docs/architecture/17-tenant-rls-runbook.md.

import { spawn } from "node:child_process";
import { promises as fsp } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";
import { dispatchAdHocAlert } from "../services/notifications/driftsko-alerts";

const TAG = "ProdSnapshotRefresh";

// Samme guard-mønster som rls-nightly-dry-run.ts — DB-navn som matcher
// dette KAN IKKE være prod, så vi nekter å dumpe det (snapshot-en ville
// bare være tom shadow-state og overskrevet den ekte prod-en).
const FORBIDDEN_SOURCE_PATTERN = /(shadow|dryrun|dry_run|_test|^test$|vitest)/i;

const DEST_DIR_DEFAULT = path.resolve(process.cwd(), ".local/prod-snapshot");
const STATE_FILENAME = "state.json";
const LATEST_POINTER = "latest.path";
const SNAPSHOT_PREFIX = "snapshot-";
const SNAPSHOT_SUFFIX = ".dump";
const RETENTION_COUNT_DEFAULT = 7;
const FAILURE_ALERT_THRESHOLD = 2;
const DEFAULT_TIMEOUT_MS = Number(
  process.env.PROD_SNAPSHOT_TIMEOUT_MS ?? `${2 * 60 * 60 * 1000}`,
);

// Default-liste over tabeller hvor *dataen* aldri skal forlate prod.
// Strukturen (schema) tas med, men radene utelates. Refresh-skriptet
// kan supplere med ekstra masking via PROD_SNAPSHOT_MASK_SQL.
const DEFAULT_EXCLUDED_TABLES = [
  "connector_secrets",
  "psp_webhook_events",
  "psp_webhook_event_dedup",
  "session",
  "sessions",
  "api_tokens",
  "service_account_keys",
  "two_factor_secrets",
];

export interface ProdSnapshotResult {
  status: "skipped" | "ok" | "already_done" | "failed";
  reason?: string;
  snapshotPath?: string;
  bytes?: number;
  consecutiveFailures?: number;
  alertStatus?: string;
  prunedSnapshots?: number;
}

interface SpawnLike {
  (
    cmd: string,
    args: string[],
    opts: { env: NodeJS.ProcessEnv; cwd: string; timeoutMs: number },
  ): Promise<{ code: number; stdout: string; stderr: string }>;
}

interface ClockLike {
  now(): Date;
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
        resolve({ code: 124, stdout, stderr: stderr + "\n[prod-snapshot] Timeout — sendte SIGKILL." });
        return;
      }
      resolve({ code: typeof code === "number" ? code : 1, stdout, stderr });
    });
  });
};

const defaultClock: ClockLike = { now: () => new Date() };

let spawnImpl: SpawnLike = defaultSpawn;
let dispatcher: typeof dispatchAdHocAlert = dispatchAdHocAlert;
let clock: ClockLike = defaultClock;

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
export function __setClockForTesting(next: ClockLike): ClockLike {
  const prev = clock;
  clock = next;
  return prev;
}
export function __resetForTesting(): void {
  spawnImpl = defaultSpawn;
  dispatcher = dispatchAdHocAlert;
  clock = defaultClock;
}

function extractDbName(url: string): string | null {
  try {
    const m = /^[^?]*\/([^/?]+)(\?.*)?$/.exec(url);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function todayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function snapshotTimestamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

interface SnapshotState {
  lastSuccessAt: string | null;
  lastSuccessPath: string | null;
  lastSuccessBytes: number | null;
  lastFailureAt: string | null;
  lastFailureMessage: string | null;
  consecutiveFailures: number;
}

const EMPTY_STATE: SnapshotState = {
  lastSuccessAt: null,
  lastSuccessPath: null,
  lastSuccessBytes: null,
  lastFailureAt: null,
  lastFailureMessage: null,
  consecutiveFailures: 0,
};

async function readState(destDir: string): Promise<SnapshotState> {
  const file = path.join(destDir, STATE_FILENAME);
  if (!existsSync(file)) return { ...EMPTY_STATE };
  try {
    const raw = await fsp.readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    return {
      lastSuccessAt: parsed.lastSuccessAt ?? null,
      lastSuccessPath: parsed.lastSuccessPath ?? null,
      lastSuccessBytes: typeof parsed.lastSuccessBytes === "number" ? parsed.lastSuccessBytes : null,
      lastFailureAt: parsed.lastFailureAt ?? null,
      lastFailureMessage: parsed.lastFailureMessage ?? null,
      consecutiveFailures: Number(parsed.consecutiveFailures ?? 0),
    };
  } catch (err) {
    logger.warn(TAG, "Klarte ikke lese state.json — antar tom state", { error: String(err) });
    return { ...EMPTY_STATE };
  }
}

async function writeState(destDir: string, state: SnapshotState): Promise<void> {
  const file = path.join(destDir, STATE_FILENAME);
  await fsp.writeFile(file, JSON.stringify(state, null, 2) + "\n", "utf8");
}

async function writeLatestPointer(destDir: string, snapshotPath: string): Promise<void> {
  await fsp.writeFile(path.join(destDir, LATEST_POINTER), snapshotPath + "\n", "utf8");
}

async function pruneOldSnapshots(destDir: string, keep: number): Promise<number> {
  if (!existsSync(destDir)) return 0;
  const entries = await fsp.readdir(destDir);
  const snapshots = entries
    .filter((n) => n.startsWith(SNAPSHOT_PREFIX) && n.endsWith(SNAPSHOT_SUFFIX))
    .sort();
  if (snapshots.length <= keep) return 0;
  const toDelete = snapshots.slice(0, snapshots.length - keep);
  let pruned = 0;
  for (const name of toDelete) {
    try {
      await fsp.unlink(path.join(destDir, name));
      pruned += 1;
    } catch (err) {
      logger.warn(TAG, "Klarte ikke slette gammelt snapshot", { name, error: String(err) });
    }
  }
  return pruned;
}

function parseExcludedTables(raw: string | undefined): string[] {
  if (raw === undefined) return DEFAULT_EXCLUDED_TABLES;
  const trimmed = raw.trim();
  if (trimmed === "") return [];
  return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return todayKey(a) === todayKey(b);
}

/**
 * Hoved-entrypoint. Kjøres fra `runDailyTasks` i `server/scheduler/index.ts`
 * og fra `processRlsNightlyDryRun` (inline før refresh-cmd, så ordering er
 * garantert selv om parallell-batchen i scheduleren ikke garanterer det).
 *
 * Returnerer alltid — kaster aldri — så en feil i denne jobben aldri kan
 * ta ned hele daily-passet eller dry-run-jobben.
 */
export async function processProdSnapshotRefresh(): Promise<ProdSnapshotResult> {
  const enabled = String(process.env.PROD_SNAPSHOT_ENABLED ?? "").toLowerCase() === "true";
  if (!enabled) {
    return { status: "skipped", reason: "PROD_SNAPSHOT_ENABLED!=true" };
  }

  const sourceUrl = process.env.PROD_SNAPSHOT_SOURCE_DB_URL?.trim();
  if (!sourceUrl) {
    logger.warn(TAG, "PROD_SNAPSHOT_ENABLED=true men PROD_SNAPSHOT_SOURCE_DB_URL mangler");
    return { status: "skipped", reason: "PROD_SNAPSHOT_SOURCE_DB_URL missing" };
  }

  const dbName = extractDbName(sourceUrl);
  if (!dbName) {
    logger.error(TAG, "Klarte ikke å finne DB-navn i source-URL — hopper over");
    return { status: "skipped", reason: "kunne ikke parse DB-navn" };
  }
  if (FORBIDDEN_SOURCE_PATTERN.test(dbName)) {
    logger.error(TAG, "Avbryter — source-DB-navn ser ut som shadow/test", { dbName });
    return { status: "skipped", reason: `DB '${dbName}' ser ut som shadow/test og kan ikke være snapshot-kilde` };
  }

  const destDir = process.env.PROD_SNAPSHOT_DEST_DIR?.trim() || DEST_DIR_DEFAULT;
  await fsp.mkdir(destDir, { recursive: true }).catch(() => undefined);

  const state = await readState(destDir);
  const now = clock.now();

  // Idempotency: hvis siste suksess var i samme UTC-døgn, ikke re-dump.
  if (state.lastSuccessAt) {
    const last = new Date(state.lastSuccessAt);
    if (!isNaN(last.getTime()) && isSameUtcDay(last, now) && state.lastSuccessPath && existsSync(state.lastSuccessPath)) {
      logger.info(TAG, "Snapshot allerede tatt i dag — hopper over", {
        lastSuccessAt: state.lastSuccessAt,
        snapshotPath: state.lastSuccessPath,
      });
      return {
        status: "already_done",
        snapshotPath: state.lastSuccessPath,
        bytes: state.lastSuccessBytes ?? undefined,
        consecutiveFailures: 0,
      };
    }
  }

  const pgDumpBin = process.env.PROD_SNAPSHOT_PG_DUMP_BIN?.trim() || "pg_dump";
  const excluded = parseExcludedTables(process.env.PROD_SNAPSHOT_EXCLUDE_TABLE_DATA);
  const retentionCount = Math.max(
    1,
    Number(process.env.PROD_SNAPSHOT_RETENTION_COUNT ?? RETENTION_COUNT_DEFAULT),
  );

  const ts = snapshotTimestamp(now);
  const snapshotPath = path.join(destDir, `${SNAPSHOT_PREFIX}${ts}${SNAPSHOT_SUFFIX}`);

  const args: string[] = [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--compress=6",
    `--file=${snapshotPath}`,
  ];
  for (const tbl of excluded) {
    args.push(`--exclude-table-data=${tbl}`);
  }
  args.push(sourceUrl);

  logger.info(TAG, "Starter pg_dump", {
    dbName,
    snapshotPath,
    excludedTables: excluded.length,
  });

  let dumpCode = 1;
  let dumpErr = "";
  try {
    const res = await spawnImpl(pgDumpBin, args, {
      env: process.env,
      cwd: process.cwd(),
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    dumpCode = res.code;
    dumpErr = res.stderr;
  } catch (err) {
    dumpErr = String(err);
  }

  if (dumpCode !== 0) {
    // Rydd opp en evt. half-skrevet dump-fil.
    if (existsSync(snapshotPath)) {
      await fsp.unlink(snapshotPath).catch(() => undefined);
    }
    const consecutive = state.consecutiveFailures + 1;
    const failureMessage = `pg_dump exit ${dumpCode}: ${dumpErr.slice(-500)}`;
    const newState: SnapshotState = {
      ...state,
      lastFailureAt: now.toISOString(),
      lastFailureMessage: failureMessage,
      consecutiveFailures: consecutive,
    };
    await writeState(destDir, newState);
    logger.error(TAG, "pg_dump feilet", {
      exitCode: dumpCode,
      consecutiveFailures: consecutive,
      stderrTail: dumpErr.slice(-1000),
    });

    let alertStatus = "skipped";
    if (consecutive >= FAILURE_ALERT_THRESHOLD) {
      const dayKey = todayKey(now);
      try {
        const alert = await dispatcher({
          kind: "prod_snapshot_failed",
          entityKey: `prod-snapshot|${dayKey}`,
          title: `Prod-snapshot feilet ${consecutive} dager på rad`,
          message:
            `Den nattlige pg_dump-en av prod-DB-en '${dbName}' har feilet ${consecutive} dager på rad ` +
            `(siste feil ${now.toISOString()}). Det betyr at RLS-dry-run-en (#3111) jobber mot en ` +
            `stadig mer utdatert shadow-state, og glemt-scope-regresjoner på nye tabeller blir ikke ` +
            `oppdaget. Sjekk pg_dump-tilgang, disk i ${destDir}, og at PROD_SNAPSHOT_SOURCE_DB_URL ` +
            `fortsatt er gyldig.\n\nSiste feilmelding:\n${failureMessage}`,
          link: "/admin/_shell/driftsko",
        });
        alertStatus = alert.status;
      } catch (err) {
        logger.error(TAG, "Klarte ikke dispatche prod_snapshot_failed", { error: String(err) });
        alertStatus = "failed";
      }
    }

    return {
      status: "failed",
      reason: failureMessage,
      consecutiveFailures: consecutive,
      alertStatus,
    };
  }

  let bytes = 0;
  try {
    const stat = await fsp.stat(snapshotPath);
    bytes = stat.size;
  } catch (err) {
    logger.warn(TAG, "Klarte ikke stat-e snapshot-fil", { snapshotPath, error: String(err) });
  }

  await writeLatestPointer(destDir, snapshotPath);

  const prunedSnapshots = await pruneOldSnapshots(destDir, retentionCount).catch((err) => {
    logger.warn(TAG, "Pruning feilet", { error: String(err) });
    return 0;
  });

  const newState: SnapshotState = {
    lastSuccessAt: now.toISOString(),
    lastSuccessPath: snapshotPath,
    lastSuccessBytes: bytes,
    lastFailureAt: state.lastFailureAt,
    lastFailureMessage: state.lastFailureMessage,
    consecutiveFailures: 0,
  };
  await writeState(destDir, newState);

  logger.info(TAG, "Snapshot ferdig", { snapshotPath, bytes, prunedSnapshots });
  return {
    status: "ok",
    snapshotPath,
    bytes,
    consecutiveFailures: 0,
    prunedSnapshots,
  };
}
