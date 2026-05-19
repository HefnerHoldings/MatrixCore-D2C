// Task #2792 — Sandbox-runtime for tredjeparts-app-kode.
// Task #2814 — Selve script-kjøringen flyttet ut av admin-prosessen og
// inn i en pool av `worker_threads` med harde V8-grenser. Se
// `sandbox-worker-pool.ts` for detaljer. CPU-taket (≤200 ms/kall jf.
// trussel-katalog T-N3) håndheves fortsatt med `vm.Script` inni
// workeren, mens minne-taket nå håndheves av V8 (workeren krasjer med
// `ERR_WORKER_OUT_OF_MEMORY`) i stedet for en delta-måling i admin-
// prosessen. Rate-limit per installasjon håndteres av `rate-limit.ts`.
//
// Konteksten som extension-koden får tildelt inneholder KUN:
//   * et `matrixcore`-objekt — workeren bygger et tynt proxy-skall som
//     RPC-er alle metode-kall tilbake til admin-prosessen, hvor det
//     ekte `host-api.ts` (whitelisted) håndhever scope-sjekk og DB-
//     tilgang. Workeren har ingen DB- eller secret-tilgang selv.
//   * en minimal `console.log` som buffres lokalt i workeren og
//     returneres til admin som del av resultatet.
//   * et `__input`-objekt med argumentene fra invokeren.
// Ingen `process`, `require`, `globalThis`-binding, timers eller
// network-globaler er tilgjengelig (jf. T-N1). Async er TILLATT, men
// hele Promise-en må resolve innenfor CPU-vinduet — ellers anses
// kallet som timeout. Workeren har i tillegg en `Promise.race` mot
// `setTimeout` slik at hengende host-API-kall ikke kan brukes til
// ressurs-utmattelse, og admin-prosessen har en hard wall-clock
// timeout som terminerer workeren hvis den ikke svarer i det hele tatt.
//
// Brudd på grenser → auto-suspendering av installasjonen + audit-log-
// rad (`actor_type='app_installation'`) + varslings-stub mot tenant og
// utvikler. Hvert (også vellykket) kall blir audit-logget jf.
// trussel-katalog T-N2/T-N3 og policy-dokumentets krav om full
// sporbarhet.

import { and, eq, isNull } from "drizzle-orm";

import { db } from "../../db";
import { logger } from "../../logger";
import {
  auditLogs,
  marketplaceAppInstallations,
  marketplaceAppScopeGrants,
  marketplaceApps,
} from "@shared/schema";

import { buildHostApi, type HostContext } from "./host-api";
import { checkAndRecordCall } from "./rate-limit";
import { issueScopeToken, verifyScopeToken } from "./scope-tokens";
import {
  sandboxWorkerPool,
  type RunInWorkerResult,
} from "./sandbox-worker-pool";
import { createAdminNotification } from "../../notifications";
import { sendGenericEmail } from "../../email";

export const SANDBOX_CPU_LIMIT_MS = 200;
export const SANDBOX_MEMORY_LIMIT_BYTES = 64 * 1024 * 1024;
export const SANDBOX_RATE_LIMIT_PER_MIN = 50;

export type SandboxFailureReason =
  | "rate_limited"
  | "timeout"
  | "memory_exceeded"
  | "scope_denied"
  | "script_error"
  | "compile_error"
  | "invalid_token"
  | "installation_inactive";

export interface SandboxInvokeArgs {
  installationId: string;
  /** Script-tekst — bør være en IIFE eller et uttrykk som leverer
   *  resultatet (`(async () => { ... })()`). */
  code: string;
  /** Argumentene som blir tilgjengelig som `__input` i sandbox-konteksten. */
  input?: unknown;
  /** Allerede utstedt scope-token. Hvis ikke gitt utsteder vi et nytt
   *  basert på alle aktive scope-grants for installasjonen. */
  token?: string;
}

export interface SandboxInvokeResult {
  ok: boolean;
  reason?: SandboxFailureReason;
  result?: unknown;
  error?: string;
  durationMs: number;
  memoryDeltaBytes: number;
  logs: string[];
  suspended?: boolean;
}

interface InstallationLoaded {
  installationId: string;
  tenantId: string;
  appId: string;
  developerEmail: string | null;
  scopes: string[];
  active: boolean;
}

async function loadInstallation(
  installationId: string,
): Promise<InstallationLoaded | null> {
  const rows = await db
    .select({
      id: marketplaceAppInstallations.id,
      tenantId: marketplaceAppInstallations.tenantId,
      appId: marketplaceAppInstallations.appId,
      status: marketplaceAppInstallations.status,
      developerEmail: marketplaceApps.developerEmail,
    })
    .from(marketplaceAppInstallations)
    .leftJoin(marketplaceApps, eq(marketplaceApps.id, marketplaceAppInstallations.appId))
    .where(eq(marketplaceAppInstallations.id, installationId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const grants = await db
    .select({ scope: marketplaceAppScopeGrants.scope })
    .from(marketplaceAppScopeGrants)
    .where(
      and(
        eq(marketplaceAppScopeGrants.installationId, installationId),
        isNull(marketplaceAppScopeGrants.revokedAt),
      ),
    );
  return {
    installationId: row.id,
    tenantId: row.tenantId,
    appId: row.appId,
    developerEmail: row.developerEmail ?? null,
    scopes: grants.map((g) => g.scope),
    active: row.status === "active",
  };
}

async function writeAudit(args: {
  installationId: string;
  tenantId: string;
  action: string;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: `app_installation:${args.installationId}`,
      action: args.action,
      entityType: "marketplace_app_installation",
      entityId: args.installationId,
      details: {
        actor_type: "app_installation",
        tenant_id: args.tenantId,
        ...args.details,
      },
    });
  } catch (err) {
    logger.warn("sandbox-runner/audit", "" + (err as Error).message);
  }
}

// Task #2815 — Throttle for varsler ved auto-suspendering. Sandbox-runner
// kan i prinsippet trigge suspendInstallation flere ganger pr installasjon
// hvis polling-løkker eller retries treffer rate-limit/timeout før status
// rekker å bli "suspended" i DB. Vi holder et in-memory map (per Node-
// prosess) med siste notify-tidspunkt pr installasjon og hopper over
// e-post + in-app-varsel innenfor `SUSPEND_NOTIFY_THROTTLE_MS`. Audit-
// loggen skrives uansett (full sporbarhet kreves av T-N2).
export const SUSPEND_NOTIFY_THROTTLE_MS = 60 * 60 * 1000; // 1 time
const lastNotifyAt = new Map<string, number>();

export function resetSuspendNotifyThrottle(): void {
  lastNotifyAt.clear();
}

function reasonHuman(reason: SandboxFailureReason): string {
  switch (reason) {
    case "rate_limited":
      return "for mange kall pr minutt";
    case "timeout":
      return "skriptet brukte for lang tid";
    case "memory_exceeded":
      return "skriptet brukte for mye minne";
    default:
      return reason;
  }
}

async function loadAppMeta(appId: string): Promise<{ name: string; slug: string } | null> {
  try {
    const rows = await db
      .select({ name: marketplaceApps.name, slug: marketplaceApps.slug })
      .from(marketplaceApps)
      .where(eq(marketplaceApps.id, appId))
      .limit(1);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

async function suspendInstallation(args: {
  installationId: string;
  tenantId: string;
  appId: string;
  reason: SandboxFailureReason;
  detail: string;
  developerEmail: string | null;
}): Promise<void> {
  try {
    await db
      .update(marketplaceAppInstallations)
      .set({
        status: "suspended",
        suspendedReason: `auto:${args.reason}:${args.detail}`.slice(0, 500),
        updatedAt: new Date(),
      })
      .where(eq(marketplaceAppInstallations.id, args.installationId));
  } catch (err) {
    logger.warn("sandbox-runner/suspend", "" + (err as Error).message);
  }
  await writeAudit({
    installationId: args.installationId,
    tenantId: args.tenantId,
    action: "app_installation.auto_suspended",
    details: { reason: args.reason, detail: args.detail },
  });

  const now = Date.now();
  const last = lastNotifyAt.get(args.installationId) ?? 0;
  const throttled = now - last < SUSPEND_NOTIFY_THROTTLE_MS;
  if (throttled) {
    await writeAudit({
      installationId: args.installationId,
      tenantId: args.tenantId,
      action: "marketplace_app.notify_throttled",
      details: {
        reason: args.reason,
        detail: args.detail,
        last_notify_at: new Date(last).toISOString(),
      },
    });
    return;
  }
  lastNotifyAt.set(args.installationId, now);

  const meta = await loadAppMeta(args.appId);
  const appName = meta?.name ?? "App";
  const reasonText = reasonHuman(args.reason);

  // 1) In-app-varsel til tenant-admin via admin_notifications-pipelinen.
  try {
    await createAdminNotification(
      "app_installation_suspended",
      `App suspendert: ${appName}`,
      `Tredjeparts-appen «${appName}» ble automatisk suspendert (${reasonText}). Du må re-aktivere den fra App-markedet før den virker igjen.`,
      `/admin/app-market/installations/${args.installationId}`,
    );
    await writeAudit({
      installationId: args.installationId,
      tenantId: args.tenantId,
      action: "marketplace_app.notify_tenant",
      details: {
        channel: "in_app",
        template: "app_auto_suspended",
        reason: args.reason,
        detail: args.detail,
        delivered: true,
      },
    });
  } catch (err) {
    logger.warn("sandbox-runner/notify-tenant", "" + (err as Error).message);
  }

  // 2) E-post til app-utvikleren via Resend-wrapperen.
  if (args.developerEmail) {
    const subject = `[MatrixCORE] «${appName}» auto-suspendert (${args.reason})`;
    const supportUrl = "https://matrixcore.no/support";
    const html = `
      <p>Hei,</p>
      <p>Installasjonen av appen din <strong>${escapeHtml(appName)}</strong>
      (slug <code>${escapeHtml(meta?.slug ?? "")}</code>) hos en tenant ble
      automatisk suspendert av sandbox-runneren.</p>
      <ul>
        <li><strong>Årsak:</strong> ${escapeHtml(args.reason)} — ${escapeHtml(reasonText)}</li>
        <li><strong>Detalj:</strong> ${escapeHtml(args.detail)}</li>
        <li><strong>Installasjons-id:</strong> ${escapeHtml(args.installationId)}</li>
      </ul>
      <p>Tenant-admin må re-aktivere installasjonen før appen kjører igjen.
      Trenger du hjelp? Kontakt oss på
      <a href="${supportUrl}">${supportUrl}</a>.</p>
      <p>Vennlig hilsen,<br/>MatrixCORE</p>
    `;
    let emailDelivered = false;
    let emailError: string | null = null;
    try {
      const res = await sendGenericEmail({
        to: args.developerEmail,
        subject,
        html,
        type: "app_auto_suspended",
        relatedEntityType: "marketplace_app_installation",
        relatedEntityId: args.installationId,
        metadata: {
          tenant_id: args.tenantId,
          app_id: args.appId,
          reason: args.reason,
          detail: args.detail,
        },
      });
      emailDelivered = res.ok;
      if (!res.ok) emailError = res.error ?? "unknown";
    } catch (err) {
      emailError = (err as Error).message;
    }
    await writeAudit({
      installationId: args.installationId,
      tenantId: args.tenantId,
      action: "marketplace_app.notify_developer",
      details: {
        channel: "email",
        to: args.developerEmail,
        template: "app_auto_suspended",
        reason: args.reason,
        detail: args.detail,
        delivered: emailDelivered,
        error: emailError,
      },
    });
  }
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Bygger schema-objekt som beskriver hvilke `matrixcore.*`-funksjoner
 * workeren skal eksponere. Workeren bygger et tynt proxy-skall basert på
 * dette og RPC-er hvert metode-kall tilbake hit. Schema-et utledes
 * automatisk fra `buildHostApi`-resultatet slik at nye host-funksjoner
 * blir tilgjengelige uten manuell oppdatering av worker-koden.
 */
function computeHostSchema(api: Record<string, unknown>): Record<string, true | string[]> {
  const schema: Record<string, true | string[]> = {};
  for (const [key, value] of Object.entries(api)) {
    if (key === "scopes" || key === "installation") continue;
    if (typeof value === "function") {
      schema[key] = true;
      continue;
    }
    if (value && typeof value === "object") {
      const methods = Object.keys(value as Record<string, unknown>).filter(
        (m) => typeof (value as Record<string, unknown>)[m] === "function",
      );
      if (methods.length > 0) schema[key] = methods;
    }
  }
  return schema;
}

/**
 * Slår opp en host-API-funksjon basert på sti og kaller den. Brukes
 * av worker-poolen som RPC-handler — `args` kommer fra worker-proxyen
 * og er allerede sanert gjennom structured-clone.
 */
async function dispatchHostCall(
  api: Record<string, unknown>,
  path: string[],
  args: unknown[],
): Promise<unknown> {
  let node: unknown = api;
  for (const segment of path) {
    if (node && typeof node === "object" && segment in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[segment];
    } else {
      const err = new Error(`unknown_host_method:${path.join(".")}`);
      (err as NodeJS.ErrnoException).code = "unknown_host_method";
      throw err;
    }
  }
  if (typeof node !== "function") {
    const err = new Error(`not_callable:${path.join(".")}`);
    (err as NodeJS.ErrnoException).code = "not_callable";
    throw err;
  }
  return await (node as (...a: unknown[]) => unknown)(...args);
}

export async function invokeSandbox(args: SandboxInvokeArgs): Promise<SandboxInvokeResult> {
  const startedAt = Date.now();
  const logs: string[] = [];

  const inst = await loadInstallation(args.installationId);
  if (!inst) {
    return {
      ok: false,
      reason: "installation_inactive",
      error: "installation_not_found",
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
    };
  }
  if (!inst.active) {
    await writeAudit({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
      action: "app_installation.invoke_blocked",
      details: { reason: "installation_inactive" },
    });
    return {
      ok: false,
      reason: "installation_inactive",
      error: "installation_not_active",
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
    };
  }

  // Scope-token: bruk innsendt token (sandboxen kan f.eks. ha lagret en
  // 15-min-token fra en tidligere admin-flow), eller utsted en på flekken
  // basert på aktive scope-grants.
  let tokenPayload = args.token ? verifyScopeToken(args.token) : null;
  if (args.token && !tokenPayload) {
    await writeAudit({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
      action: "app_installation.invoke_blocked",
      details: { reason: "invalid_token" },
    });
    return {
      ok: false,
      reason: "invalid_token",
      error: "invalid_or_expired_token",
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
    };
  }
  if (!tokenPayload) {
    const issued = issueScopeToken({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
      scopes: inst.scopes,
    });
    tokenPayload = verifyScopeToken(issued.token)!;
  }
  if (
    tokenPayload.installationId !== inst.installationId ||
    tokenPayload.tenantId !== inst.tenantId
  ) {
    return {
      ok: false,
      reason: "invalid_token",
      error: "token_mismatch",
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
    };
  }

  const rate = checkAndRecordCall(
    inst.installationId,
    Date.now(),
    SANDBOX_RATE_LIMIT_PER_MIN,
  );
  if (!rate.ok) {
    await suspendInstallation({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
      appId: inst.appId,
      reason: "rate_limited",
      detail: `${rate.count}/${rate.limit} per ${rate.windowMs}ms`,
      developerEmail: inst.developerEmail,
    });
    return {
      ok: false,
      reason: "rate_limited",
      error: `rate_limit_exceeded:${rate.count}/${rate.limit}`,
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
      suspended: true,
    };
  }

  const hostCtx: HostContext = {
    installationId: inst.installationId,
    tenantId: inst.tenantId,
    scopes: new Set(tokenPayload.scopes),
    logs,
  };
  const hostApi = buildHostApi(hostCtx);
  const schema = computeHostSchema(hostApi);

  // Kjør koden i en isolert worker. Workeren har eget V8-heap
  // (`maxOldGenerationSizeMb`) og kan krasjes uten å påvirke admin-
  // prosessen. Host-API-kall RPC-es tilbake hit, hvor den ekte
  // `host-api.ts` håndhever scope-sjekk og DB-tilgang.
  let workerOutcome: RunInWorkerResult;
  try {
    workerOutcome = await sandboxWorkerPool.run({
      code: args.code,
      input: args.input ?? null,
      scopes: tokenPayload.scopes,
      installation: { id: inst.installationId, tenantId: inst.tenantId },
      schema,
      cpuLimitMs: SANDBOX_CPU_LIMIT_MS,
      // Hard wall-clock-grense som backup hvis workeren henger fullstendig.
      // CPU-vinduet i workeren er allerede 200 ms; en sunn invocasjon vil
      // svare på ~200 ms + DB-tid. 2 s gir rikelig grace uten å la en
      // hengende worker blokkere admin-API-et.
      hardTimeoutMs: Math.max(2000, SANDBOX_CPU_LIMIT_MS * 10),
      memoryLimitMb: Math.max(
        32,
        Math.ceil(SANDBOX_MEMORY_LIMIT_BYTES / (1024 * 1024)),
      ),
      hostDispatch: (path, hostArgs) => dispatchHostCall(hostApi, path, hostArgs),
    });
  } catch (err) {
    logger.warn("sandbox-runner/worker", "" + (err as Error).message);
    workerOutcome = {
      ok: false,
      reason: "script_error",
      error: (err as Error).message ?? String(err),
      logs: [],
      memoryDeltaBytes: 0,
    };
  }

  if (workerOutcome.logs.length > 0) logs.push(...workerOutcome.logs);

  let result: unknown = workerOutcome.result;
  let failure: { reason: SandboxFailureReason; error: string } | null = null;
  if (!workerOutcome.ok) {
    const reason = (workerOutcome.reason ?? "script_error") as SandboxFailureReason;
    failure = { reason, error: workerOutcome.error ?? "sandbox_error" };
  }

  const durationMs = Date.now() - startedAt;
  // Workeren har egen V8-isolate, så vi rapporterer dens heap-delta.
  // Admin-prosessens egen heap-delta er irrelevant nå som koden ikke
  // lenger kjører her. Beholder feltet av hensyn til audit-historikk.
  const memoryDeltaBytes = workerOutcome.memoryDeltaBytes;
  let suspended = false;
  if (failure && (failure.reason === "timeout" || failure.reason === "memory_exceeded")) {
    await suspendInstallation({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
      appId: inst.appId,
      reason: failure.reason,
      detail: failure.error.slice(0, 200),
      developerEmail: inst.developerEmail,
    });
    suspended = true;
  }

  await writeAudit({
    installationId: inst.installationId,
    tenantId: inst.tenantId,
    action: failure ? "app_installation.invoke_failed" : "app_installation.invoke_ok",
    details: {
      reason: failure?.reason ?? null,
      error: failure?.error ?? null,
      duration_ms: durationMs,
      memory_delta_bytes: memoryDeltaBytes,
      scopes: tokenPayload.scopes,
      rate_count: rate.count,
    },
  });

  if (failure) {
    return {
      ok: false,
      reason: failure.reason,
      error: failure.error,
      durationMs,
      memoryDeltaBytes,
      logs,
      suspended,
    };
  }

  return { ok: true, result, durationMs, memoryDeltaBytes, logs };
}

export { issueScopeToken, verifyScopeToken } from "./scope-tokens";
