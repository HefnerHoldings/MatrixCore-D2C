// Task #2969 — Minimal resume-state for tunge scheduler-jobber.
//
// Hver tick claimer scheduleren en `automation_runs`-rad for hver tung
// jobb (subscription-renewal, abandoned-cart, webhook-deliveries). Hvis
// det allerede ligger en `running`-rad innenfor
// `HEAVY_JOB_RESUME_WINDOW_MIN` minutter uten `finished_at`, eller en
// rad eid av samme PID (= forrige tikk er fortsatt i gang i samme
// prosess), hopper vi over. Etter vinduet betraktes raden som forlatt
// (krasj) og vi får lov til å kjøre igjen — med mindre PID-en matcher.
//
// Dette er BEVISST minimalt. Ingen full state-machine, ingen lease-
// renewal — bare nok til at en krasj-restart innenfor vinduet ikke
// re-kjører tunge jobber som kanskje fortsatt holder på.
//
// Skip-betingelsen er bevisst formulert med PID-OR-en fra task #2969
// sin arkitektur-constraint: "skip-logikken må ikke blokkere første
// kjøring etter normal serverrestart (sjekk started_at < 10 min ELLER
// process_pid matcher)". Etter en graceful restart vil forrige PID
// alltid ha satt `finished_at`, så ingen rad blir igjen å matche.
// Etter en krasj uten finished_at: hvis PID-en var en annen prosess og
// raden er eldre enn vinduet, antar vi krasj og kjører på nytt.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "SchedulerRunClaim";
const DEFAULT_WINDOW_MIN = 10;

function windowMinutes(): number {
  const raw = process.env.HEAVY_JOB_RESUME_WINDOW_MIN;
  if (!raw) return DEFAULT_WINDOW_MIN;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WINDOW_MIN;
}

const currentPid = (): number => process.pid;

// Returnerer `null` hvis vi skal hoppe over jobben (en pågående run
// finnes innenfor vinduet eller eies av denne prosessen). Ellers
// returnerer den `runId` for en nyopprettet `running`-rad, som
// kalleren MÅ sende til `releaseHeavyJob` ved slutt/feil.
export async function claimHeavyJob(kind: string): Promise<string | null> {
  const win = windowMinutes();
  const pid = currentPid();
  try {
    return await db.transaction(async (tx) => {
      // Serialiser claim-forsøk på tvers av tick-overlap og noder via
      // advisory-lock på (KIND, "heavy-job-claim").
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(
          hashtext(${"automation_runs:heavy:" + kind}),
          hashtext(${"claim"})
        )
      `);

      // Skip hvis det finnes en pågående run som enten er innenfor
      // vinduet ELLER eies av nåværende PID.
      const inFlightResult = await tx.execute<{
        id: string;
        started_at: string;
        pid: number | string | null;
      }>(sql`
        SELECT id,
               started_at::text AS started_at,
               (details->>'process_pid')::int AS pid
        FROM automation_runs
        WHERE kind = ${kind}
          AND status = 'running'
          AND finished_at IS NULL
          AND (
            started_at > NOW() - (${win}::text || ' minutes')::interval
            OR (details->>'process_pid')::int = ${pid}
          )
        ORDER BY started_at DESC
        LIMIT 1
      `);
      const inFlightRows =
        (inFlightResult as { rows?: Array<{ id: string; started_at: string; pid: number | string | null }> }).rows ??
        (inFlightResult as unknown as Array<{ id: string; started_at: string; pid: number | string | null }>);
      const inFlight = inFlightRows?.[0];
      if (inFlight) {
        logger.info(
          TAG,
          `Skipper ${kind} — pågående run id=${inFlight.id} started_at=${inFlight.started_at} pid=${inFlight.pid ?? "?"}`,
        );
        return null;
      }

      // Marker eldre uferdige rader som forlatt så de ikke blokkerer
      // framtidige kjøringer (krasj-rydding). Vi setter dem til
      // 'failed' med en tydelig grunn.
      await tx.execute(sql`
        UPDATE automation_runs
        SET status = 'failed',
            finished_at = NOW(),
            error_message = COALESCE(error_message, 'abandoned_by_scheduler')
        WHERE kind = ${kind}
          AND status = 'running'
          AND finished_at IS NULL
      `);

      const referenceId = new Date().toISOString();
      const inserted = await tx.execute<{ id: string }>(sql`
        INSERT INTO automation_runs (kind, reference_id, status, details)
        VALUES (
          ${kind},
          ${referenceId},
          'running',
          jsonb_build_object('process_pid', ${pid}::int, 'source', 'scheduler')
        )
        RETURNING id
      `);
      const insertedRows =
        (inserted as { rows?: Array<{ id: string }> }).rows ??
        (inserted as unknown as Array<{ id: string }>);
      return insertedRows?.[0]?.id ?? null;
    });
  } catch (err) {
    // Fail-open: hvis vi ikke kan claime, kjør jobben uten claim.
    logger.warn(TAG, `claimHeavyJob feilet for ${kind} — kjører uten claim`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function releaseHeavyJob(
  runId: string | null,
  status: "completed" | "failed",
  details?: Record<string, unknown>,
): Promise<void> {
  if (!runId) return;
  try {
    await db.execute(sql`
      UPDATE automation_runs
      SET status = ${status},
          finished_at = NOW(),
          details = details || ${JSON.stringify(details ?? {})}::jsonb
      WHERE id = ${runId}
    `);
  } catch (err) {
    logger.warn(TAG, `releaseHeavyJob feilet for run=${runId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Convenience-wrapper: claim → run → release. Returnerer `undefined`
// hvis vi hoppet over, eller resultatet fra `fn` ellers.
export async function withHeavyJobClaim<T>(
  kind: string,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  const runId = await claimHeavyJob(kind);
  if (runId === null) {
    // Enten skipped (annen run i flight) eller claim feilet (fail-open).
    // Begge tilfeller: kjør uten å skrive release-rad.
    return undefined;
  }
  try {
    const result = await fn();
    await releaseHeavyJob(runId, "completed");
    return result;
  } catch (err) {
    await releaseHeavyJob(runId, "failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

// Backward-kompat alias for tester / call-sites som bare vil sjekke.
export async function shouldSkipHeavyJob(kind: string): Promise<boolean> {
  const win = windowMinutes();
  const pid = currentPid();
  try {
    const result = await db.execute<{ id: string }>(sql`
      SELECT id
      FROM automation_runs
      WHERE kind = ${kind}
        AND status = 'running'
        AND finished_at IS NULL
        AND (
          started_at > NOW() - (${win}::text || ' minutes')::interval
          OR (details->>'process_pid')::int = ${pid}
        )
      LIMIT 1
    `);
    const rows = (result as { rows?: Array<{ id: string }> }).rows ?? (result as unknown as Array<{ id: string }>);
    return !!rows?.[0];
  } catch {
    return false;
  }
}
