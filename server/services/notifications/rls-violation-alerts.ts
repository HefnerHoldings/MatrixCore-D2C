// Task #3099 — Telemetri-alarm for Postgres RLS-policy-brudd.
//
// Når `RLS_ENFORCED=true` håndhever Postgres `FORCE ROW LEVEL SECURITY`
// på `orders`/`customers`/`communication_logs`/`audit_logs`/
// `dsar_requests`. En rute som glemmer å pakke queryen i
// `withTenantScope` vil oftest enten:
//   - returnere 0 rader (SELECT uten matchende policy), eller
//   - kaste Postgres-feil "new row violates row-level security policy" /
//     "permission denied" på INSERT/UPDATE/DELETE.
//
// Denne modulen detekterer den siste klassen og dispatcher et drift-
// varsel slik at en glemt rute fanges opp første gang den treffes i
// prod (i stedet for å stå i stillhet og lekke / blokkere requests).
//
// Patternet er bevisst bredt: vi matcher både "row-level security",
// "permission denied for row" og "violates row-level security" — alle
// Postgres-formuleringer for samme klasse feil.

import { logger } from "../../logger";
import {
  ALERT_KINDS,
  dispatchAdHocAlert,
  type AlertKind,
} from "./driftsko-alerts";

// Indirection så test-koden kan injisere en stub i stedet for å treffe
// ekte DB/utsendelse. Default peker rett på `dispatchAdHocAlert`.
type DispatchAdHoc = typeof dispatchAdHocAlert;
let dispatcher: DispatchAdHoc = dispatchAdHocAlert;

/** Test-only — bytt ut dispatcheren. Returner forrige så test kan
 *  restore i `after`. */
export function __setDispatcherForTesting(next: DispatchAdHoc): DispatchAdHoc {
  const prev = dispatcher;
  dispatcher = next;
  return prev;
}

const RLS_ERROR_PATTERN =
  /(row-level security|permission denied for row|new row violates row-level security|policy for relation)/i;

/**
 * Returner true hvis `err` ser ut som et Postgres RLS-policy-brudd.
 * Brukes også av tester for å verifisere at vi matcher.
 */
export function isRlsViolationError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  if (!msg) return false;
  if (!RLS_ERROR_PATTERN.test(msg)) return false;
  return true;
}

/**
 * Detekter en RLS-feil og dispatch et drift-varsel én gang per (route,
 * tenant)-kombinasjon innenfor dedup-vinduet. Sluker egne feil — denne
 * helperen skal aldri kaste videre, siden den ofte kjøres fra en catch-
 * blokk som re-thrower originalen.
 */
export async function reportRlsViolation(
  err: unknown,
  context: {
    route?: string | null;
    tenantId?: string | null;
    table?: string | null;
  } = {},
): Promise<void> {
  try {
    if (!isRlsViolationError(err)) return;

    const route = context.route ?? "ukjent-rute";
    const tenantId = context.tenantId ?? "ukjent-tenant";
    const table = context.table ?? extractTableFromError(err);
    const message = err instanceof Error ? err.message : String(err);

    // Logg alltid — selv om dispatch skulle feile beholder vi spor i
    // app-loggen for post-mortem.
    logger.error("RlsViolation", "Postgres RLS-policy blokkerte query", {
      route,
      tenantId,
      table,
      error: message,
    });

    // AlertKind må ligge i ALERT_KINDS for at snooze-/UI-laget skal
    // godta den. Fail-safe sjekk så vi ikke krasjer hvis noen skulle
    // fjerne kind-en uten å rydde her.
    const kind: AlertKind = "rls_policy_violation";
    if (!ALERT_KINDS.includes(kind)) {
      logger.warn("RlsViolation", "AlertKind ikke registrert — hopper over dispatch", { kind });
      return;
    }

    // entityKey er bevisst (route + tenant) — vi vil ha ett varsel pr.
    // rute-tenant-kombinasjon i dedup-vinduet, ikke ett pr. request.
    await dispatcher({
      kind,
      entityKey: `${route}|${tenantId}`,
      title: `RLS-brudd i ${route}`,
      message:
        `Postgres avviste en query mot ${table ?? "ukjent tabell"} for tenant ${tenantId}.\n` +
        `Sannsynlig årsak: rute "${route}" gjør en query utenfor withTenantScope(), eller setter ` +
        `feil tenant_id på INSERT/UPDATE (WITH CHECK).\n\nPostgres-feil:\n${message}`,
      link: "/admin/_shell/driftsko",
    });
  } catch (dispatchErr) {
    // Aldri kast videre — dette er kun telemetri.
    logger.warn("RlsViolation", "Kunne ikke dispatche RLS-varsel", {
      error: dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr),
    });
  }
}

/**
 * Postgres-RLS-feilmeldinger inneholder ofte `relation "<tabell>"`.
 * Trekk ut tabellnavnet hvis vi finner det, ellers null.
 */
function extractTableFromError(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : String(err);
  const m = /relation "([^"]+)"/.exec(msg) || /for table "([^"]+)"/.exec(msg);
  return m?.[1] ?? null;
}
