// Task #1986 — Kunder K-4: Customer Journey Map.
// Slår sammen ordre, kommunikasjon, surveys, health-snapshots,
// touchpoints og support-tråder til ett kronologisk swimlane-feed
// pr. kunde. Ingen LLM-kall — ren aggregat-query.
import { db } from "../db";
import { sql } from "drizzle-orm";

export type JourneyLane =
  | "order"
  | "communication"
  | "survey"
  | "health"
  | "touchpoint"
  | "support"
  | "subscription";

export interface JourneyEvent {
  id: string;
  lane: JourneyLane;
  occurredAt: string;
  title: string;
  body?: string | null;
  meta?: Record<string, unknown>;
}

export interface JourneyMap {
  customerId: string;
  windowDays: number;
  events: JourneyEvent[];
  laneCounts: Record<JourneyLane, number>;
}

export async function buildJourneyMap(customerId: string, windowDays: number = 365): Promise<JourneyMap> {
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const events: JourneyEvent[] = [];

  // Ordre
  const orderRows = (await db.execute(sql`
    SELECT id, status, order_value, currency, created_at
    FROM orders WHERE customer_id = ${customerId} AND created_at >= ${since}
    ORDER BY created_at DESC LIMIT 200
  `)).rows as Array<any>;
  for (const o of orderRows) {
    events.push({
      id: `order:${o.id}`,
      lane: "order",
      occurredAt: new Date(o.created_at).toISOString(),
      title: `Ordre ${String(o.id).slice(0, 8)} (${o.status})`,
      body: `${(Number(o.order_value ?? 0) / 100).toFixed(2)} ${o.currency ?? "NOK"}`,
      meta: { orderId: o.id, status: o.status, valueOre: Number(o.order_value ?? 0) },
    });
  }

  // Kommunikasjon
  const commRows = (await db.execute(sql`
    SELECT id, channel, subject, status, created_at
    FROM communication_logs
    WHERE (related_customer_id = ${customerId} OR customer_id = ${customerId})
      AND created_at >= ${since}
    ORDER BY created_at DESC LIMIT 200
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const c of commRows) {
    events.push({
      id: `comm:${c.id}`,
      lane: "communication",
      occurredAt: new Date(c.created_at).toISOString(),
      title: `${c.channel ?? "kanal"}: ${c.subject ?? ""}`.slice(0, 80),
      body: c.status,
      meta: { channel: c.channel },
    });
  }

  // Surveys (NPS-svar via survey_invitations.customer_id)
  const surveyRows = (await db.execute(sql`
    SELECT sr.id, sr.score, sr.comment, sr.created_at
    FROM survey_responses sr
    JOIN survey_invitations si ON si.id = sr.invitation_id
    WHERE si.customer_id = ${customerId} AND sr.created_at >= ${since}
    ORDER BY sr.created_at DESC LIMIT 50
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const s of surveyRows) {
    events.push({
      id: `survey:${s.id}`,
      lane: "survey",
      occurredAt: new Date(s.created_at).toISOString(),
      title: `Survey-svar${s.score !== null ? ` (score ${s.score})` : ""}`,
      body: s.comment ?? null,
      meta: { score: s.score },
    });
  }

  // Health-snapshots (samples — én pr. uke for å holde grafen lesbar)
  const healthRows = (await db.execute(sql`
    SELECT snapshot_date, health_score, components
    FROM customer_health_history
    WHERE customer_id = ${customerId} AND snapshot_date >= ${since.toISOString().split("T")[0]}
    ORDER BY snapshot_date DESC LIMIT 100
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const h of healthRows) {
    events.push({
      id: `health:${h.snapshot_date}`,
      lane: "health",
      occurredAt: new Date(h.snapshot_date).toISOString(),
      title: `Health-score ${h.health_score}`,
      body: null,
      meta: { components: h.components },
    });
  }

  // Touchpoints (siste 50, via visitor_id på ordre)
  const tpRows = (await db.execute(sql`
    SELECT t.id, t.page, t.event_kind, t.created_at
    FROM touchpoints t
    WHERE t.visitor_id IN (
      SELECT DISTINCT visitor_id FROM orders
      WHERE customer_id = ${customerId} AND visitor_id IS NOT NULL
    )
    AND t.created_at >= ${since}
    ORDER BY t.created_at DESC LIMIT 50
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const t of tpRows) {
    events.push({
      id: `tp:${t.id}`,
      lane: "touchpoint",
      occurredAt: new Date(t.created_at).toISOString(),
      title: `${t.event_kind ?? "view"}: ${t.page ?? ""}`.slice(0, 80),
      meta: { page: t.page, kind: t.event_kind },
    });
  }

  // Support-tråder
  const supRows = (await db.execute(sql`
    SELECT id, subject, status, last_message_at, created_at
    FROM support_threads
    WHERE customer_id = ${customerId} AND created_at >= ${since}
    ORDER BY created_at DESC LIMIT 50
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const s of supRows) {
    events.push({
      id: `sup:${s.id}`,
      lane: "support",
      occurredAt: new Date(s.created_at).toISOString(),
      title: `Sak: ${s.subject ?? ""}`.slice(0, 80),
      body: s.status,
      meta: { status: s.status },
    });
  }

  // Abonnement-events (pause/resume/cancel)
  const subRows = (await db.execute(sql`
    SELECT se.id, se.kind, se.created_at, s.id AS subscription_id
    FROM subscription_events se
    JOIN subscriptions s ON s.id = se.subscription_id
    WHERE s.customer_id = ${customerId} AND se.created_at >= ${since}
    ORDER BY se.created_at DESC LIMIT 50
  `).catch(() => ({ rows: [] }))).rows as Array<any>;
  for (const s of subRows) {
    events.push({
      id: `sub:${s.id}`,
      lane: "subscription",
      occurredAt: new Date(s.created_at).toISOString(),
      title: `Abo: ${s.kind}`,
      meta: { subscriptionId: s.subscription_id, kind: s.kind },
    });
  }

  events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const laneCounts: Record<JourneyLane, number> = {
    order: 0, communication: 0, survey: 0, health: 0, touchpoint: 0, support: 0, subscription: 0,
  };
  for (const e of events) laneCounts[e.lane] = (laneCounts[e.lane] ?? 0) + 1;

  return { customerId, windowDays, events: events.slice(0, 500), laneCounts };
}
