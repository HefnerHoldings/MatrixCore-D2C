// Task #2653 — Proaktiv varsling til tenant-admin når et BaaS-webhook-
// endepunkt nærmer seg eller når auto-disable-terskelen i
// `webhook-dispatcher.ts` (consecutive_failures >= 10).
//
// Task #3066 — All varsel-utsending går nå gjennom `dispatch()` slik at
// hver alarm havner i drift-innboksen med riktig kategori, tenantId og
// stabil dedupKey. dispatch() håndterer admin-bjella + opt-in e-post pr.
// bruker — vi sender ikke lenger e-post direkte fra denne filen, så
// "kategori = drift" og "tenant = …"-filtrene i innboksen får fylt rader.

import { logger } from "../../logger";
import { dispatch } from "./dispatch";

const TAG = "WebhookEndpointAlerts";

interface AlertEndpoint {
  id: string;
  url: string;
  description: string | null;
  tenantId: string;
  consecutiveFailures: number;
  errorMessage: string | null;
  responseCode: number | null;
}

export type WebhookAlertKind = "near_threshold" | "auto_disabled";

function renderTitle(kind: WebhookAlertKind, ep: AlertEndpoint): string {
  if (kind === "auto_disabled") {
    return `Webhook-endepunkt auto-deaktivert — ${ep.url}`;
  }
  return `Webhook-endepunkt nærmer seg auto-disable (${ep.consecutiveFailures}/10) — ${ep.url}`;
}

function renderBody(kind: WebhookAlertKind, ep: AlertEndpoint): string {
  const intro = kind === "auto_disabled"
    ? `Endepunktet under har feilet 10 ganger på rad og er nå slått av. ` +
      `Ingen nye webhook-leveranser sendes før dere re-enabler det fra ` +
      `Admin → Utvikler → Webhooks.`
    : `Endepunktet under har feilet ${ep.consecutiveFailures} ganger på rad. ` +
      `Vi auto-deaktiverer ved 10. Sjekk mottakeren før det skjer.`;
  const errLine = ep.errorMessage || ep.responseCode
    ? `\nSiste feil: ${ep.responseCode ? `HTTP ${ep.responseCode}` : "nettverksfeil"}` +
      (ep.errorMessage ? ` — ${ep.errorMessage}` : "")
    : "";
  const desc = ep.description ? `\nBeskrivelse: ${ep.description}` : "";
  return `${intro}\n\nURL: ${ep.url}${desc}\nPåfølgende feil: ${ep.consecutiveFailures} / 10${errLine}`;
}

export async function sendWebhookEndpointAlert(
  kind: WebhookAlertKind,
  ep: AlertEndpoint,
): Promise<void> {
  try {
    const severity = kind === "auto_disabled" ? "critical" : "warning";
    const cooldownHours = kind === "auto_disabled" ? 24 : 6;
    await dispatch({
      tenantId: ep.tenantId,
      category: "drift",
      kind: `webhook_endpoint_${kind}`,
      severity,
      title: renderTitle(kind, ep),
      body: renderBody(kind, ep),
      // Én rad pr. endepunkt × kind i cooldown-vinduet — webhook-dispatcher
      // dedupliserer allerede på sin side via notifiedNearThresholdAt, men
      // dedupKey her sikrer at en restart eller race ikke skriver duplikat
      // i drift-innboksen.
      dedupKey: `webhook_endpoint:${ep.id}:${kind}`,
      cooldownHours,
      sourceUrl: "/admin/_shell/utvikler",
      metadata: {
        endpointId: ep.id,
        url: ep.url,
        description: ep.description,
        consecutiveFailures: ep.consecutiveFailures,
        errorMessage: ep.errorMessage,
        responseCode: ep.responseCode,
      },
    });
    logger.info(TAG, "Sendte webhook-varsel via dispatch", {
      tenantId: ep.tenantId, endpointId: ep.id, kind,
    });
  } catch (err) {
    logger.warn(TAG, "Klarte ikke sende webhook-varsel", {
      tenantId: ep.tenantId, endpointId: ep.id, kind,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const __testing = { renderTitle, renderBody };
