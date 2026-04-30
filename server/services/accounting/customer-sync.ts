// Toveis kunde-synk mellom MatrixCore og eksterne regnskaps-systemer
// (Tripletex, Fiken, PowerOffice, Visma). Task #455.
//
// Strategi:
//   - `connector_customer_links` holder mapping (customerId ↔ externalId).
//   - PUSH (oss → eksternt): finn kunder uten link, kall `syncCustomer`,
//     lagre returnert externalId i mapping-tabellen.
//   - PULL (eksternt → oss): be konnektor om `fetchCustomers(since)`,
//     for hver remote-kunde:
//       1) hvis externalId finnes i mapping → finn lokal kunde og oppdater
//          felter (last-write-wins basert på remote.lastModified).
//       2) hvis externalId ikke finnes, men epost matcher en eksisterende
//          kunde → opprett mapping uten å overskrive lokale felter.
//       3) ellers → opprett lokal kunde med felter fra remote og opprett
//          mapping.
//   - Konflikt-håndtering: vi sammenligner `lastSyncAt` mot
//     `remote.remoteUpdatedAt` og velger nyeste.

import { db } from "../../db";
import { eq, and, sql, inArray, desc } from "drizzle-orm";
import {
  accountingConnectors,
  connectorCustomerLinks,
  customers,
  invoices,
  type ConnectorCustomerLink,
} from "@shared/schema";
import { getConnector } from "./connectors/registry";
import { resolveAccountingConnectorConfig } from "./resolve-config";
import type { CustomerExport, RemoteCustomer, SyncCustomerResult } from "./connectors/types";
import { logger } from "../../logger";

const TAG = "CustomerSync";

interface ConnectorRow {
  id: string;
  connectorId: string;
  config: Record<string, unknown>;
}

async function loadConnectorRow(connectorRowId: string): Promise<ConnectorRow | null> {
  const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, connectorRowId));
  if (!row) return null;
  return { id: row.id, connectorId: row.connectorId, config: (row.config as Record<string, unknown>) ?? {} };
}

function buildCustomerExport(c: typeof customers.$inferSelect): CustomerExport {
  return {
    id: c.id,
    name: [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.phone || c.id,
    email: c.email ?? null,
    phone: c.phone ?? null,
    orgNumber: null,
  };
}

async function upsertLink(args: {
  connectorRowId: string;
  customerId: string;
  externalId: string;
  direction: "to_remote" | "from_remote";
  payload: unknown;
}): Promise<void> {
  await db
    .insert(connectorCustomerLinks)
    .values({
      connectorRowId: args.connectorRowId,
      customerId: args.customerId,
      externalId: args.externalId,
      lastSyncDirection: args.direction,
      lastSyncAt: new Date(),
      payload: (args.payload ?? {}) as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: [connectorCustomerLinks.connectorRowId, connectorCustomerLinks.customerId],
      set: {
        externalId: args.externalId,
        lastSyncDirection: args.direction,
        lastSyncAt: new Date(),
        payload: (args.payload ?? {}) as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export interface PushSyncSummary {
  attempted: number;
  created: number;
  updated: number;
  failed: number;
  errors: Array<{ customerId: string; error: string }>;
}

/**
 * Push lokale kunder som har faktura-aktivitet siste N dager til konnektoren.
 * For hver kunde: hvis link finnes → kall syncCustomer med externalId, ellers
 * uten — lagre returnert externalId i mapping.
 */
export async function pushCustomersToConnector(args: {
  connectorRowId: string;
  sinceDays?: number;
  triggeredBy?: string | null;
}): Promise<PushSyncSummary> {
  const row = await loadConnectorRow(args.connectorRowId);
  if (!row) throw new Error(`Konnektor ikke funnet: ${args.connectorRowId}`);
  const conn = getConnector(row.connectorId);
  if (!conn) throw new Error(`Konnektor-impl mangler: ${row.connectorId}`);
  if (!conn.syncCustomer) {
    return { attempted: 0, created: 0, updated: 0, failed: 0, errors: [] };
  }

  const sinceDays = args.sinceDays ?? 90;
  const since = new Date(Date.now() - sinceDays * 86_400_000);

  // Finn kunder med fakturaaktivitet siden cutoff
  const candidateIds = await db.execute<{ id: string }>(sql`
    SELECT DISTINCT c.id
    FROM customers c
    JOIN invoices i ON i.customer_id = c.id
    WHERE i.created_at >= ${since}
  `);
  const ids = (candidateIds.rows as Array<{ id: string }>).map((r) => r.id);
  if (ids.length === 0) {
    return { attempted: 0, created: 0, updated: 0, failed: 0, errors: [] };
  }

  const customerRows = await db.select().from(customers).where(inArray(customers.id, ids));
  const existingLinks = await db
    .select()
    .from(connectorCustomerLinks)
    .where(and(eq(connectorCustomerLinks.connectorRowId, row.id), inArray(connectorCustomerLinks.customerId, ids)));
  const linkByCustomer = new Map(existingLinks.map((l) => [l.customerId, l]));

  const summary: PushSyncSummary = { attempted: 0, created: 0, updated: 0, failed: 0, errors: [] };
  // SecretStore-rehydrert config (Task #488).
  const resolvedConfig = await resolveAccountingConnectorConfig(row);
  const ctx = { config: resolvedConfig, connectorRowId: row.id, createdBy: args.triggeredBy ?? null };

  for (const c of customerRows) {
    summary.attempted++;
    try {
      const link = linkByCustomer.get(c.id);
      const result: SyncCustomerResult = await conn.syncCustomer({
        customer: buildCustomerExport(c),
        externalId: link?.externalId ?? null,
      }, ctx);

      if (!result.ok || !result.externalId) {
        summary.failed++;
        summary.errors.push({ customerId: c.id, error: result.errorMessage ?? "ukjent feil" });
        continue;
      }
      await upsertLink({
        connectorRowId: row.id,
        customerId: c.id,
        externalId: result.externalId,
        direction: "to_remote",
        payload: { action: result.action, raw: result.raw ?? null },
      });
      if (result.action === "created") summary.created++;
      else if (result.action === "updated") summary.updated++;
    } catch (err) {
      summary.failed++;
      const message = err instanceof Error ? err.message : String(err);
      summary.errors.push({ customerId: c.id, error: message });
      logger.warn(TAG, `pushCustomersToConnector — feil for ${c.id}: ${message}`);
    }
  }
  logger.info(TAG, `pushCustomersToConnector ferdig: ${summary.created} opprettet, ${summary.updated} oppdatert, ${summary.failed} feilet`);
  return summary;
}

export interface PullSyncSummary {
  attempted: number;
  created: number;
  linkedExisting: number;
  updated: number;
  skippedConflict: number;
  failed: number;
}

/**
 * Pull endrede kunder fra eksternt regnskaps-system og avstem mot
 * vår kunde-tabell. Konflikter løses med "siste oppdaterer vinner"
 * basert på `remoteUpdatedAt` vs vår lokale `updated_at`.
 */
export async function pullCustomersFromConnector(args: {
  connectorRowId: string;
  since?: string;
  triggeredBy?: string | null;
}): Promise<PullSyncSummary> {
  const row = await loadConnectorRow(args.connectorRowId);
  if (!row) throw new Error(`Konnektor ikke funnet: ${args.connectorRowId}`);
  const conn = getConnector(row.connectorId);
  if (!conn) throw new Error(`Konnektor-impl mangler: ${row.connectorId}`);
  if (!conn.fetchCustomers) {
    return { attempted: 0, created: 0, linkedExisting: 0, updated: 0, skippedConflict: 0, failed: 0 };
  }

  // SecretStore-rehydrert config (Task #488).
  const resolvedConfig = await resolveAccountingConnectorConfig(row);
  const ctx = { config: resolvedConfig, connectorRowId: row.id, createdBy: args.triggeredBy ?? null };
  const fetchResult = await conn.fetchCustomers({ since: args.since }, ctx);
  if (!fetchResult.ok) {
    throw new Error(fetchResult.errorMessage ?? "fetchCustomers feilet");
  }

  const summary: PullSyncSummary = {
    attempted: 0,
    created: 0,
    linkedExisting: 0,
    updated: 0,
    skippedConflict: 0,
    failed: 0,
  };

  for (const remote of fetchResult.customers) {
    summary.attempted++;
    try {
      await ingestRemoteCustomer({ connectorRowId: row.id, remote, summary });
    } catch (err) {
      summary.failed++;
      logger.warn(TAG, `pullCustomersFromConnector — feil for ${remote.externalId}: ${String(err)}`);
    }
  }

  logger.info(TAG, `pullCustomersFromConnector ferdig: ${summary.created} opprettet, ${summary.linkedExisting} koblet til eksisterende, ${summary.updated} oppdatert, ${summary.skippedConflict} hoppet over (lokalt nyere)`);
  return summary;
}

async function ingestRemoteCustomer(args: {
  connectorRowId: string;
  remote: RemoteCustomer;
  summary: PullSyncSummary;
}): Promise<void> {
  const { remote, connectorRowId, summary } = args;

  // Steg 1: finnes link allerede?
  const [existingLink] = await db
    .select()
    .from(connectorCustomerLinks)
    .where(and(
      eq(connectorCustomerLinks.connectorRowId, connectorRowId),
      eq(connectorCustomerLinks.externalId, remote.externalId),
    ))
    .limit(1);

  if (existingLink) {
    const [local] = await db.select().from(customers).where(eq(customers.id, existingLink.customerId));
    if (!local) {
      // Linken peker på en kunde som er slettet — fjern linken.
      await db.delete(connectorCustomerLinks).where(eq(connectorCustomerLinks.id, existingLink.id));
      summary.failed++;
      return;
    }
    // Konflikt-deteksjon: hvis lokal updatedAt > remote.remoteUpdatedAt, hopp over
    const remoteAt = remote.remoteUpdatedAt ? new Date(remote.remoteUpdatedAt) : null;
    const localAt = local.updatedAt ?? local.createdAt;
    if (remoteAt && localAt && localAt.getTime() > remoteAt.getTime()) {
      summary.skippedConflict++;
      // Oppdater bare link-payload (ikke felter)
      await db
        .update(connectorCustomerLinks)
        .set({ payload: { remote, conflict: "local_newer" }, lastSyncAt: new Date(), updatedAt: new Date() })
        .where(eq(connectorCustomerLinks.id, existingLink.id));
      return;
    }
    await applyRemoteToLocal(local.id, remote);
    await db
      .update(connectorCustomerLinks)
      .set({
        payload: { remote },
        lastSyncDirection: "from_remote",
        lastSyncAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(connectorCustomerLinks.id, existingLink.id));
    summary.updated++;
    return;
  }

  // Steg 2: matcher epost en eksisterende lokal kunde?
  if (remote.email) {
    const [byEmail] = await db.select().from(customers).where(eq(customers.email, remote.email)).limit(1);
    if (byEmail) {
      await upsertLink({
        connectorRowId,
        customerId: byEmail.id,
        externalId: remote.externalId,
        direction: "from_remote",
        payload: { remote, matchedBy: "email" },
      });
      summary.linkedExisting++;
      return;
    }
  }

  // Steg 3: opprett ny lokal kunde fra remote-data
  const [first, ...rest] = (remote.name ?? "").trim().split(/\s+/);
  // `customers.phone` er NOT NULL UNIQUE i lokal DB. For remote-kunder uten
  // telefon syntetiserer vi en deterministisk placeholder basert på externalId
  // slik at vi unngår kollisjoner — kan oppdateres senere via two-way sync.
  const phone = remote.phone ?? `connector:${connectorRowId}:${remote.externalId}`;
  const [created] = await db
    .insert(customers)
    .values({
      firstName: first ?? "",
      lastName: rest.join(" ") || null,
      email: remote.email ?? null,
      phone,
    })
    .returning();
  await upsertLink({
    connectorRowId,
    customerId: created.id,
    externalId: remote.externalId,
    direction: "from_remote",
    payload: { remote, createdLocally: true },
  });
  summary.created++;
}

async function applyRemoteToLocal(customerId: string, remote: RemoteCustomer): Promise<void> {
  const [first, ...rest] = (remote.name ?? "").trim().split(/\s+/);
  await db
    .update(customers)
    .set({
      firstName: first || sql`first_name`,
      lastName: rest.join(" ") || null,
      email: remote.email ?? sql`email`,
      phone: remote.phone ?? sql`phone`,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, customerId));
}

/**
 * Hent oppsummering av antall koblinger per konnektor — brukes i admin-UI.
 */
export async function getCustomerLinkStats(connectorRowId: string): Promise<{
  total: number;
  lastSyncAt: Date | null;
  recent: ConnectorCustomerLink[];
}> {
  const [{ count = 0 } = { count: 0 }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(connectorCustomerLinks)
    .where(eq(connectorCustomerLinks.connectorRowId, connectorRowId));

  const recent = await db
    .select()
    .from(connectorCustomerLinks)
    .where(eq(connectorCustomerLinks.connectorRowId, connectorRowId))
    .orderBy(desc(connectorCustomerLinks.lastSyncAt))
    .limit(10);

  const lastSyncAt = recent[0]?.lastSyncAt ?? null;
  return { total: Number(count) || 0, lastSyncAt, recent };
}

/**
 * Liste over kunder uten ekstern kobling — brukes som "uavstemt"-kø.
 */
export async function listUnlinkedCustomers(connectorRowId: string, limit = 50): Promise<Array<{ id: string; name: string; email: string | null }>> {
  const rows = await db.execute<{ id: string; name: string; email: string | null }>(sql`
    SELECT c.id,
           COALESCE(NULLIF(TRIM(CONCAT_WS(' ', c.first_name, c.last_name)), ''), c.email, c.phone, c.id) AS name,
           c.email
    FROM customers c
    WHERE EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id)
      AND NOT EXISTS (
        SELECT 1 FROM connector_customer_links l
        WHERE l.customer_id = c.id AND l.connector_row_id = ${connectorRowId}
      )
    ORDER BY c.created_at DESC
    LIMIT ${limit}
  `);
  return (rows.rows as Array<{ id: string; name: string; email: string | null }>);
}
