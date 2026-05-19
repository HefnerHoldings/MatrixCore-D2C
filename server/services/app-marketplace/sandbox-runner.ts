// Task #2792 — Sandbox-runtime for tredjeparts-app-kode.
//
// Bygger på Node.js `node:vm` med `vm.Script(...).runInNewContext({ timeout })`
// som CPU-tak (≤200 ms/kall jf. trussel-katalog T-N3). Minne-bruk
// estimeres via delta i `process.memoryUsage().heapUsed` over kallet
// (best-effort — for harde garantier må prod kjøre runneren som
// dedikert worker med `--max-old-space-size`). Rate-limit per
// installasjon håndteres av `rate-limit.ts`.
//
// Konteksten som extension-koden får tildelt inneholder KUN:
//   * et `matrixcore`-objekt bygget av `host-api.ts` (whitelisted)
//   * en minimal `console.log` som videresender til host-loggen
//   * et `__input`-objekt med argumentene fra invokeren
// Ingen `process`, `require`, `globalThis`-binding, timers eller
// network-globaler er tilgjengelig (jf. T-N1). Async er TILLATT, men
// hele Promise-en må resolve innenfor CPU-vinduet — ellers anses
// kallet som timeout. Vi venter med `Promise.race` mot en separat
// `setTimeout` i host slik at hengende host-API-kall ikke kan brukes
// til ressurs-utmattelse.
//
// Brudd på grenser → auto-suspendering av installasjonen + audit-log-
// rad (`actor_type='app_installation'`) + varslings-stub mot tenant og
// utvikler. Hvert (også vellykket) kall blir audit-logget jf.
// trussel-katalog T-N2/T-N3 og policy-dokumentets krav om full
// sporbarhet.

import vm from "node:vm";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "../../db";
import { logger } from "../../logger";
import {
  auditLogs,
  marketplaceAppInstallations,
  marketplaceAppScopeGrants,
  marketplaceApps,
} from "@shared/schema";

import { buildHostApi, ScopeDeniedError, type HostContext } from "./host-api";
import { checkAndRecordCall } from "./rate-limit";
import { issueScopeToken, verifyScopeToken } from "./scope-tokens";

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

async function suspendInstallation(args: {
  installationId: string;
  tenantId: string;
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
  // Varslings-stubber: skriv egne audit-rader som notifications-pipelinen
  // kan plukke opp. Vi unngår å koble direkte til e-post/Resend her for
  // å holde sandbox-modulen fri for I/O-avhengigheter.
  await writeAudit({
    installationId: args.installationId,
    tenantId: args.tenantId,
    action: "marketplace_app.notify_tenant",
    details: {
      channel: "in_app",
      template: "app_auto_suspended",
      reason: args.reason,
      detail: args.detail,
    },
  });
  if (args.developerEmail) {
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
      },
    });
  }
}

function buildSandboxContext(hostApi: Record<string, unknown>, input: unknown, logs: string[]) {
  const sandbox: Record<string, unknown> = {
    matrixcore: hostApi,
    __input: input,
    console: {
      log: (...parts: unknown[]) => {
        if (logs.length >= 100) return;
        const text = parts
          .map((p) => (typeof p === "string" ? p : safeJson(p)))
          .join(" ")
          .slice(0, 1000);
        logs.push(text);
      },
    },
  };
  return vm.createContext(sandbox, {
    name: "matrixcore-app-sandbox",
    codeGeneration: { strings: false, wasm: false },
  });
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export async function invokeSandbox(args: SandboxInvokeArgs): Promise<SandboxInvokeResult> {
  const startedAt = Date.now();
  const startMem = process.memoryUsage().heapUsed;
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
  const ctx = buildSandboxContext(hostApi, args.input, logs);

  let script: vm.Script;
  try {
    script = new vm.Script(args.code, { filename: "extension.js" });
  } catch (err) {
    return {
      ok: false,
      reason: "compile_error",
      error: (err as Error).message,
      durationMs: Date.now() - startedAt,
      memoryDeltaBytes: 0,
      logs,
    };
  }

  let result: unknown;
  let failure: { reason: SandboxFailureReason; error: string } | null = null;
  try {
    const sync = script.runInContext(ctx, {
      timeout: SANDBOX_CPU_LIMIT_MS,
      breakOnSigint: true,
    });
    if (sync && typeof (sync as { then?: unknown }).then === "function") {
      result = await Promise.race([
        Promise.resolve(sync),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("script execution timed out")),
            SANDBOX_CPU_LIMIT_MS,
          ),
        ),
      ]);
    } else {
      result = sync;
    }
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    if (err instanceof ScopeDeniedError) {
      failure = { reason: "scope_denied", error: msg };
    } else if (/timed out|Script execution timed out/i.test(msg)) {
      failure = { reason: "timeout", error: msg };
    } else {
      failure = { reason: "script_error", error: msg };
    }
  }

  const durationMs = Date.now() - startedAt;
  const memoryDeltaBytes = process.memoryUsage().heapUsed - startMem;
  let suspended = false;
  if (!failure && memoryDeltaBytes > SANDBOX_MEMORY_LIMIT_BYTES) {
    failure = {
      reason: "memory_exceeded",
      error: `memory_delta_bytes=${memoryDeltaBytes}`,
    };
  }
  if (failure && (failure.reason === "timeout" || failure.reason === "memory_exceeded")) {
    await suspendInstallation({
      installationId: inst.installationId,
      tenantId: inst.tenantId,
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
