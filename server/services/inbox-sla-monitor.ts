// Task #454 + Task #1893 — Innboks SLA-monitor.
//
// Skanner åpne support_threads (status NOT IN ('resolved','closed')) mot
// konfigurerte SLA-er per `slaCategory`. For hver tråd som har brutt
// `firstResponseMinutes` (uten `firstResponseAt`) eller `resolutionMinutes`
// (uten `resolvedAt`) registrerer vi:
//   1. En admin_notifications-rad (type=`support_sla_breach`) — én pr.
//      (threadId, breach-type) via NOT EXISTS-sjekk på `link`.
//   2. WebSocket-broadcast `support:sla_breach` så åpne admin-klienter
//      kan refetche innboks-listen umiddelbart.
//   3. Hvis SLA-en har `escalateOnBreach=true` og `escalationRecipients`
//      er satt: send e-post / SMS til mottakerne. Idempotens arves fra
//      sjekken i (1) — vi sender kun e-post når vi opprettet ny notif.
//
// Tråden har allerede `lastCustomerMessageAt` så vi måler riktig
// "venter-på-svar"-vindu (ikke fra tråd-opprettelse).

import { and, eq, isNull, isNotNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  supportThreads,
  inboxSlaConfigs,
  adminNotifications,
  type InboxSlaConfig,
} from "@shared/schema";

const TAG = "InboxSLA";
const BATCH_LIMIT = 500;

export interface InboxSlaMonitorBreach {
  threadId: string;
  category: string;
  ageMinutes: number;
  firstResponseBreached: boolean;
  resolutionBreached: boolean;
  escalated: boolean;
  notified: boolean;
}

export interface InboxSlaMonitorResult {
  scanned: number;
  configured: number;
  breached: number;
  escalated: number;
  notified: number;
  emailsSent: number;
  smsSent: number;
  breaches: InboxSlaMonitorBreach[];
}

function buildBreachLink(threadId: string, kind: "first_response" | "resolution"): string {
  return `/admin/kundeservice/innboks?sak=${threadId}&breach=${kind}`;
}

interface EscalationRecipients {
  email: string[];
  sms: string[];
}

function parseEscalationRecipients(raw: unknown): EscalationRecipients {
  const out: EscalationRecipients = { email: [], sms: [] };
  if (!raw || typeof raw !== "object") return out;
  const v = raw as Record<string, unknown>;
  if (Array.isArray(v.email)) {
    out.email = v.email.filter((e): e is string => typeof e === "string" && e.includes("@"));
  }
  if (Array.isArray(v.sms)) {
    out.sms = v.sms.filter((s): s is string => typeof s === "string" && s.length >= 4);
  }
  return out;
}

export async function runInboxSlaMonitor(): Promise<InboxSlaMonitorResult> {
  const slaRows = await db.select().from(inboxSlaConfigs);
  const slaByCat = new Map<string, InboxSlaConfig>();
  for (const s of slaRows) slaByCat.set(s.category, s);
  const fallback = slaByCat.get("default") ?? null;

  const result: InboxSlaMonitorResult = {
    scanned: 0,
    configured: slaRows.length,
    breached: 0,
    escalated: 0,
    notified: 0,
    emailsSent: 0,
    smsSent: 0,
    breaches: [],
  };

  if (slaByCat.size === 0) {
    logger.info(TAG, "Ingen SLA-konfigurasjon — hopper over skann.");
    return result;
  }

  // Vi ser bare på saker fra siste 30 dager: eldre saker som ikke er
  // resolved/closed kan trygt ignoreres her — monitor-siden er for
  // live-overvåkning.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const openThreads = await db
    .select()
    .from(supportThreads)
    .where(
      and(
        sql`${supportThreads.status} NOT IN ('resolved', 'closed')`,
        sql`${supportThreads.createdAt} >= ${since}`,
      ),
    )
    .limit(BATCH_LIMIT);

  result.scanned = openThreads.length;

  // Lazy-import for å unngå sirkulære avhengigheter / unødvendig load
  // i tester som ikke trigger SLA-pathway.
  const { createAdminNotification } = await import("../notifications");
  const { broadcastCrossInstance } = await import("../websocket");

  let sendGenericEmail: typeof import("../email").sendGenericEmail | null = null;
  let sendSmsRaw: typeof import("../sms").sendSmsRaw | null = null;

  const now = Date.now();

  for (const thread of openThreads) {
    const sla = slaByCat.get(thread.slaCategory) ?? fallback;
    if (!sla) continue;

    // "Venter på svar"-vindu = lastCustomerMessageAt → nå.
    // Faller tilbake til createdAt hvis aldri sett kunde-melding.
    const baseTime = thread.lastCustomerMessageAt ?? thread.createdAt;
    const ageMs = now - new Date(baseTime).getTime();
    const ageMinutes = Math.round(ageMs / 60_000);

    const firstResponseBreached =
      thread.firstResponseAt == null && ageMs > sla.firstResponseMinutes * 60_000;
    const resolutionBreached =
      thread.resolvedAt == null && ageMs > sla.resolutionMinutes * 60_000;

    if (!firstResponseBreached && !resolutionBreached) continue;
    result.breached += 1;

    let notified = false;
    let escalated = false;

    // Vi prioriterer å varsle om resolution-brudd hvis begge utløst,
    // men registrerer separat link så vi kan eskalere first_response
    // først og resolution senere uten kollisjon.
    const breachKind: "first_response" | "resolution" = resolutionBreached
      ? "resolution"
      : "first_response";
    const link = buildBreachLink(thread.id, breachKind);

    // Idempotens: én notifikasjon per (threadId, breach-type).
    const exists = await db
      .select({ id: adminNotifications.id })
      .from(adminNotifications)
      .where(
        and(
          eq(adminNotifications.type, "support_sla_breach"),
          eq(adminNotifications.link, link),
        ),
      )
      .limit(1);

    const isNew = exists.length === 0;

    if (isNew) {
      const title =
        breachKind === "resolution"
          ? `Sak ${thread.id.slice(0, 8)} har brutt løsningsfristen`
          : `Sak ${thread.id.slice(0, 8)} har brutt første-svar-fristen`;
      const message =
        breachKind === "resolution"
          ? `Kategori ${thread.slaCategory}: ${ageMinutes} min siden siste kundemelding (frist ${sla.resolutionMinutes} min). Tildelt: ${thread.assignedTo ?? "ingen"}.`
          : `Kategori ${thread.slaCategory}: ${ageMinutes} min uten første svar (frist ${sla.firstResponseMinutes} min). Tildelt: ${thread.assignedTo ?? "ingen"}.`;

      const created = await createAdminNotification(
        "support_sla_breach",
        title,
        message,
        link,
      );
      if (created) {
        notified = true;
        result.notified += 1;
        // WS-broadcast så åpne admin-klienter umiddelbart re-fetcher
        // sla-status og innboks-listen.
        try {
          broadcastCrossInstance("support:sla_breach", {
            threadId: thread.id,
            frontId: thread.frontId,
            category: thread.slaCategory,
            breachKind,
            ageMinutes,
            assignedTo: thread.assignedTo,
            notificationId: created.id,
          });
        } catch (err) {
          logger.warn(TAG, "broadcastCrossInstance feilet", { error: String(err) });
        }
      }

      // Eskalering: send e-post / SMS til mottakere konfigurert per
      // SLA-kategori. Kjøres KUN når notifikasjonen ble nyopprettet
      // (dvs. ikke ved hvert pass) for å unngå spam.
      if (notified && sla.escalateOnBreach) {
        const recipients = parseEscalationRecipients(sla.escalationRecipients);
        const hasAny = recipients.email.length > 0 || recipients.sms.length > 0;
        if (hasAny) {
          escalated = true;
          result.escalated += 1;

          // Last lazy slik at testing av rene SLA-grenseverdier ikke
          // krever Resend/Twilio i tre.
          if (recipients.email.length > 0 && !sendGenericEmail) {
            try { sendGenericEmail = (await import("../email")).sendGenericEmail; } catch {}
          }
          if (recipients.sms.length > 0 && !sendSmsRaw) {
            try { sendSmsRaw = (await import("../sms")).sendSmsRaw; } catch {}
          }

          const emailHtml = `
            <p><strong>${title}</strong></p>
            <p>${message}</p>
            <p><a href="${link}">Åpne saken</a></p>
          `;
          if (sendGenericEmail) {
            for (const to of recipients.email) {
              try {
                const r = await sendGenericEmail({
                  to,
                  subject: `[Innboks-SLA] ${title}`,
                  html: emailHtml,
                  type: "support_sla_breach",
                  relatedEntityType: "support_thread",
                  relatedEntityId: thread.id,
                  metadata: {
                    threadId: thread.id,
                    breachKind,
                    notificationId: created.id,
                    frontId: thread.frontId,
                  },
                  frontId: thread.frontId,
                });
                if (r.ok) result.emailsSent += 1;
                else logger.warn(TAG, "SLA-eskalerings-mail feilet", { to, error: r.error });
              } catch (err) {
                logger.error(TAG, "SLA-eskalerings-mail kastet", { to, error: String(err) });
              }
            }
          }
          if (sendSmsRaw) {
            const smsBody = `[Innboks-SLA] ${title}. ${message}`.slice(0, 320);
            for (const to of recipients.sms) {
              try {
                await sendSmsRaw({ to, body: smsBody });
                result.smsSent += 1;
              } catch (err) {
                logger.error(TAG, "SLA-eskalerings-SMS kastet", { to, error: String(err) });
              }
            }
          }
        }
      }

      logger.warn(
        TAG,
        `Sak ${thread.id} (kat=${thread.slaCategory}) brudd=${breachKind} alder=${ageMinutes}min notified=${notified} escalated=${escalated}`,
      );
    }

    result.breaches.push({
      threadId: thread.id,
      category: thread.slaCategory,
      ageMinutes,
      firstResponseBreached,
      resolutionBreached,
      escalated,
      notified,
    });
  }

  return {
    ...result,
    breaches: result.breaches.slice(0, 50),
  };
}
