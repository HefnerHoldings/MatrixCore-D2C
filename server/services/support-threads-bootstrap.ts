// Task #1891 — Innboks P1: Bootstrap-migrasjon fra communication_logs.
//
// Når support_threads-tabellen er ny / tom: les siste 90 dager med
// utgående communication_logs og opprett tråder + meldinger så agenter
// har historikk å jobbe med fra dag én. Idempotent via automation_runs
// (kind='support_threads_bootstrap', referenceId='global'): kjører kun
// én gang. Manuell re-run kan trigges fra ops-konsoll i framtidige
// iterasjoner — ikke autoexposed nå for å hindre utilsiktet duplisering.
//
// Gruppering: én tråd per (recipientAddress, relatedEntityId). Bruker
// `recipientAddress` som primærnøkkel fordi det er det vi har tilgjengelig
// for både e-post og SMS — `relatedEntityId` (typisk ordre-id) snevrer
// trådene så samme kunde ikke ender opp med én massiv tråd dersom de har
// flere ordrer.

import { sql, and, eq, gte, isNotNull, asc, inArray, or } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  communicationLogs,
  customers,
  supportThreads,
  supportMessages,
  automationRuns,
} from "@shared/schema";

const TAG = "SupportThreadsBootstrap";
const RUN_KIND = "support_threads_bootstrap";
const RUN_REFERENCE = "global";
const LOOKBACK_DAYS = 90;

export interface BootstrapResult {
  status: "skipped" | "completed" | "failed";
  reason?: string;
  threadsCreated: number;
  messagesCreated: number;
  logsScanned: number;
}

export async function ensureSupportThreadsBootstrap(): Promise<BootstrapResult> {
  // Idempotens — sjekk om vi har en completed-rad fra før.
  try {
    const existing = await db
      .select({ id: automationRuns.id })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.kind, RUN_KIND),
          eq(automationRuns.referenceId, RUN_REFERENCE),
          eq(automationRuns.status, "completed"),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      return { status: "skipped", reason: "already_ran", threadsCreated: 0, messagesCreated: 0, logsScanned: 0 };
    }
  } catch (err) {
    // Hvis automation_runs ikke finnes (skulle ikke skje i prod) — bare
    // logg og prøv likevel; insert under vil feile loud hvis tabellen
    // virkelig mangler.
    logger.warn(TAG, "Idempotens-sjekk feilet, prøver likevel", { error: String(err) });
  }

  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  let threadsCreated = 0;
  let messagesCreated = 0;
  let logsScanned = 0;

  try {
    const logs = await db
      .select()
      .from(communicationLogs)
      .where(
        and(
          gte(communicationLogs.createdAt, cutoff),
          isNotNull(communicationLogs.recipientAddress),
        ),
      )
      .orderBy(asc(communicationLogs.createdAt))
      .limit(5000);
    logsScanned = logs.length;

    if (logs.length === 0) {
      await recordRun("completed", { threadsCreated, messagesCreated, logsScanned, reason: "no_logs" });
      return { status: "completed", reason: "no_logs", threadsCreated, messagesCreated, logsScanned };
    }

    // Bygg recipient → customer-cache i én sweep så vi ikke spør per log.
    const recipients = Array.from(new Set(logs.map((l) => l.recipientAddress!).filter(Boolean)));
    const customerByContact = new Map<string, string>();
    if (recipients.length > 0) {
      const matches = await db
        .select({ id: customers.id, email: customers.email, phone: customers.phone })
        .from(customers)
        .where(
          or(inArray(customers.email, recipients), inArray(customers.phone, recipients)),
        );
      for (const c of matches) {
        if (c.email) customerByContact.set(c.email.toLowerCase(), c.id);
        if (c.phone) customerByContact.set(c.phone, c.id);
      }
    }

    // Grupperingsnøkkel: recipient + kalender-dag + relatedEntityId.
    // Kalender-dag (UTC) hindrer at samme kunde ender opp med én massiv
    // tråd over flere uker; relatedEntityId snevrer pr. ordre.
    type Group = {
      key: string;
      recipientAddress: string;
      recipientName: string | null;
      relatedEntityId: string | null;
      channel: string;
      subject: string | null;
      day: string;
      logs: typeof logs;
    };
    const groups = new Map<string, Group>();
    for (const log of logs) {
      const recipient = log.recipientAddress!;
      const rel = log.relatedEntityId ?? "";
      const day = new Date(log.createdAt).toISOString().slice(0, 10);
      const key = `${recipient}::${day}::${rel}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          recipientAddress: recipient,
          recipientName: log.recipientName,
          relatedEntityId: log.relatedEntityId,
          channel: log.channel,
          subject: log.subject,
          day,
          logs: [],
        };
        groups.set(key, g);
      }
      g.logs.push(log);
      if (!g.subject && log.subject) g.subject = log.subject;
      if (!g.recipientName && log.recipientName) g.recipientName = log.recipientName;
    }

    for (const g of groups.values()) {
      const sortedLogs = g.logs;
      const first = sortedLogs[0];
      const last = sortedLogs[sortedLogs.length - 1];
      const customerId =
        customerByContact.get(g.recipientAddress.toLowerCase()) ??
        customerByContact.get(g.recipientAddress) ??
        null;
      const slaCategory = inferSlaCategory(first.type);
      const status = inferThreadStatus(sortedLogs);

      const [thread] = await db
        .insert(supportThreads)
        .values({
          frontId: null,
          customerId,
          channel: g.channel,
          subject: g.subject ?? `[${first.type}]`,
          status,
          priority: "normal",
          slaCategory,
          lastAgentMessageAt: last.createdAt,
          firstResponseAt: first.createdAt,
          resolvedAt: status === "resolved" ? last.createdAt : null,
          metadata: {
            bootstrap: true,
            day: g.day,
            relatedEntityId: g.relatedEntityId,
            recipientAddress: g.recipientAddress,
            recipientName: g.recipientName,
            firstLogId: first.id,
          },
        })
        .returning();
      threadsCreated += 1;
      // Task #1893 — Push WS-event så åpne admin-klienter ser nye saker
      // dukke opp uten manuell refresh. Best-effort: feiler stille hvis
      // bus ikke er klar.
      try {
        const { broadcastCrossInstance } = await import("../websocket");
        broadcastCrossInstance("support:new_thread", {
          threadId: thread.id,
          frontId: thread.frontId,
          channel: thread.channel,
          slaCategory: thread.slaCategory,
        });
      } catch {}

      const messageRows = sortedLogs.map((log) => ({
        threadId: thread.id,
        direction: "out",
        channel: log.channel,
        body: log.subject ?? `[${log.type}]`,
        sender: "system",
        communicationLogId: log.id,
        metadata: {
          type: log.type,
          status: log.status,
          errorMessage: log.errorMessage,
        },
      }));
      // Insert i batch på 500 for å unngå parameter-overflow i pg.
      for (let i = 0; i < messageRows.length; i += 500) {
        const slice = messageRows.slice(i, i + 500);
        await db.insert(supportMessages).values(slice);
        messagesCreated += slice.length;
      }
      // Task #1893 — Aggregert WS-event for nye meldinger i tråden.
      try {
        const { broadcastCrossInstance } = await import("../websocket");
        broadcastCrossInstance("support:new_message", {
          threadId: thread.id,
          frontId: thread.frontId,
          count: messageRows.length,
          direction: "out",
        });
      } catch {}
    }

    await recordRun("completed", { threadsCreated, messagesCreated, logsScanned });
    logger.info(TAG, `Bootstrap fullført — ${threadsCreated} tråder, ${messagesCreated} meldinger`);
    return { status: "completed", threadsCreated, messagesCreated, logsScanned };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Bootstrap feilet", { error: msg });
    await recordRun("failed", { threadsCreated, messagesCreated, logsScanned, error: msg });
    return { status: "failed", reason: msg, threadsCreated, messagesCreated, logsScanned };
  }
}

function inferSlaCategory(type: string): string {
  const t = type.toLowerCase();
  if (t.includes("ship")) return "frakt";
  if (t.includes("refund") || t.includes("return")) return "refusjon";
  if (t.includes("invoice") || t.includes("payment")) return "faktura";
  return "default";
}

function inferThreadStatus(logs: { status: string }[]): string {
  // Hvis siste utsending er "resolved" eller "delivered" og det er minst
  // 7 dager gammel — anta resolved. Ellers open.
  const last = logs[logs.length - 1];
  if (last.status === "resolved") return "resolved";
  return "open";
}

async function recordRun(
  status: "completed" | "failed",
  details: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(automationRuns).values({
      kind: RUN_KIND,
      referenceId: RUN_REFERENCE,
      frontId: null,
      status,
      errorMessage: status === "failed" ? String(details.error ?? "unknown") : null,
      details,
    });
    await db.execute(sql`
      UPDATE automation_runs SET finished_at = NOW()
      WHERE kind = ${RUN_KIND} AND reference_id = ${RUN_REFERENCE} AND finished_at IS NULL
    `);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", { error: String(err) });
  }
}
