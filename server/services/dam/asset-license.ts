// Task #2496 — DAM rights-management.
//
// Lisens-mutasjoner går KUN gjennom `setAssetLicense()` slik at vi alltid
// får et før/etter-snapshot i `dam_license_history` + en audit-rad i
// `audit_logs`. Direkte UPDATE av license_*-kolonner andre steder vil
// omgå auditen — derfor er denne fila eneste skriver.
//
// `processDamLicenseExpiry()` kjører fra scheduler:
//   1) Assets som utløper innen 30 dager og ikke har fått varsel → marker
//      `license_expiry_warning_sent_at` + opprett orb-notifikasjon.
//   2) Assets der `license_expires_at < NOW()` og `license_hidden_at` er
//      null → sett `approval_status='rejected'` + `license_hidden_at=NOW()`
//      slik at storefront-/feed-pipelinen ikke publiserer dem.
//
// Begge passene er idempotente — andre kjøring i samme time finner ingen
// kandidater og er en no-op.
import { and, eq, isNull, sql, lte, gte, or, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  assets,
  damLicenseHistory,
  ASSET_LICENSE_TYPES,
  type AssetLicenseType,
} from "@shared/schema";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";

const TAG = "DAM/License";

export interface AssetLicensePatch {
  licenseType?: AssetLicenseType;
  licenseHolder?: string | null;
  licenseProofUrl?: string | null;
  licenseNotes?: string | null;
  licenseExpiresAt?: Date | string | null;
}

function snapshot(row: typeof assets.$inferSelect): Record<string, unknown> {
  return {
    licenseType: row.licenseType,
    licenseHolder: row.licenseHolder,
    licenseProofUrl: row.licenseProofUrl,
    licenseNotes: row.licenseNotes,
    licenseExpiresAt: row.licenseExpiresAt ? new Date(row.licenseExpiresAt).toISOString() : null,
    licenseHiddenAt: row.licenseHiddenAt ? new Date(row.licenseHiddenAt).toISOString() : null,
  };
}

export async function setAssetLicense(args: {
  tenantId: string;
  assetId: string;
  patch: AssetLicensePatch;
  actorId: string | null;
  reason?: string | null;
}): Promise<typeof assets.$inferSelect> {
  const [before] = await db.select().from(assets)
    .where(and(eq(assets.id, args.assetId), eq(assets.tenantId, args.tenantId)))
    .limit(1);
  if (!before) throw new Error("Asset ikke funnet");

  if (args.patch.licenseType && !ASSET_LICENSE_TYPES.includes(args.patch.licenseType)) {
    throw new Error(`Ugyldig license_type: ${args.patch.licenseType}`);
  }

  const update: Partial<typeof assets.$inferInsert> = { updatedAt: new Date() };
  if (args.patch.licenseType !== undefined) update.licenseType = args.patch.licenseType;
  if (args.patch.licenseHolder !== undefined) update.licenseHolder = args.patch.licenseHolder;
  if (args.patch.licenseProofUrl !== undefined) update.licenseProofUrl = args.patch.licenseProofUrl;
  if (args.patch.licenseNotes !== undefined) update.licenseNotes = args.patch.licenseNotes;
  if (args.patch.licenseExpiresAt !== undefined) {
    const v = args.patch.licenseExpiresAt;
    update.licenseExpiresAt = v == null ? null : (v instanceof Date ? v : new Date(v));
    // Ny utløpsdato resetter varsel-stempelet så jobben kan re-varsle.
    update.licenseExpiryWarningSentAt = null;
    // Ny utløpsdato i fremtiden ⇒ "restore" hvis tidligere skjult.
    if (update.licenseExpiresAt && update.licenseExpiresAt > new Date() && before.licenseHiddenAt) {
      update.licenseHiddenAt = null;
      if (before.approvalStatus === "rejected") {
        update.approvalStatus = "approved";
        update.approvedAt = new Date();
        update.approvedBy = args.actorId;
      }
    }
  }

  const [after] = await db.update(assets).set(update)
    .where(eq(assets.id, args.assetId)).returning();

  await db.insert(damLicenseHistory).values({
    tenantId: args.tenantId,
    assetId: args.assetId,
    action: "set",
    beforeJson: snapshot(before),
    afterJson: snapshot(after),
    actorId: args.actorId,
    reason: args.reason ?? null,
  });
  await logAuditSystem({
    actor: args.actorId ? `admin:${args.actorId}` : "system",
    action: "dam_license_set",
    entityType: "asset",
    entityId: args.assetId,
    details: { before: snapshot(before), after: snapshot(after), reason: args.reason ?? null },
  });
  return after;
}

export interface ListLicenseFilter {
  tenantId: string;
  licenseType?: AssetLicenseType;
  /** Antall dager fram i tid for "snart utløp"-filter. */
  expiringWithinDays?: number;
  /** Kun allerede utløpte. */
  expiredOnly?: boolean;
  limit?: number;
}

export async function listAssetsForLicenseAdmin(filter: ListLicenseFilter) {
  const where = [eq(assets.tenantId, filter.tenantId), isNull(assets.deletedAt)];
  if (filter.licenseType) where.push(eq(assets.licenseType, filter.licenseType));
  if (filter.expiredOnly) {
    where.push(sql`${assets.licenseExpiresAt} IS NOT NULL`);
    where.push(lte(assets.licenseExpiresAt, new Date()));
  } else if (filter.expiringWithinDays !== undefined) {
    const horizon = new Date(Date.now() + filter.expiringWithinDays * 24 * 60 * 60 * 1000);
    where.push(sql`${assets.licenseExpiresAt} IS NOT NULL`);
    where.push(gte(assets.licenseExpiresAt, new Date()));
    where.push(lte(assets.licenseExpiresAt, horizon));
  }
  return db.select().from(assets)
    .where(and(...where))
    .orderBy(sql`${assets.licenseExpiresAt} NULLS LAST`)
    .limit(Math.min(filter.limit ?? 200, 1000));
}

export async function listLicenseHistory(tenantId: string, assetId: string) {
  return db.select().from(damLicenseHistory)
    .where(and(eq(damLicenseHistory.tenantId, tenantId), eq(damLicenseHistory.assetId, assetId)))
    .orderBy(desc(damLicenseHistory.createdAt))
    .limit(200);
}

export interface LicenseExpiryResult {
  warned: number;
  hidden: number;
}

/**
 * Scheduler-entry. Idempotent — bruker `license_expiry_warning_sent_at` og
 * `license_hidden_at` som watermarks slik at gjentatte tikk ikke spammer.
 */
export async function processDamLicenseExpiry(): Promise<LicenseExpiryResult> {
  const now = new Date();
  const horizon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  // 1) Auto-hide utløpte assets som ikke allerede er skjult.
  const expired = await db.select({
    id: assets.id, tenantId: assets.tenantId, licenseExpiresAt: assets.licenseExpiresAt,
    licenseType: assets.licenseType, licenseHolder: assets.licenseHolder,
    licenseProofUrl: assets.licenseProofUrl, licenseNotes: assets.licenseNotes,
    approvalStatus: assets.approvalStatus,
  }).from(assets)
    .where(and(
      isNull(assets.deletedAt),
      isNull(assets.licenseHiddenAt),
      sql`${assets.licenseExpiresAt} IS NOT NULL`,
      lte(assets.licenseExpiresAt, now),
    ))
    .limit(500);

  for (const a of expired) {
    await db.update(assets).set({
      licenseHiddenAt: now,
      approvalStatus: "rejected",
      updatedAt: now,
    }).where(eq(assets.id, a.id));
    await db.insert(damLicenseHistory).values({
      tenantId: a.tenantId,
      assetId: a.id,
      action: "auto_hidden",
      beforeJson: { approvalStatus: a.approvalStatus, licenseHiddenAt: null },
      afterJson: { approvalStatus: "rejected", licenseHiddenAt: now.toISOString(), licenseExpiresAt: a.licenseExpiresAt },
      actorId: null,
      reason: "Lisens utløpt",
    });
    await logAuditSystem({
      actor: "system:dam-license-expiry",
      action: "dam_license_auto_hidden",
      entityType: "asset",
      entityId: a.id,
      details: { tenantId: a.tenantId, licenseExpiresAt: a.licenseExpiresAt },
    });
  }

  // 2) 30-dagers varsel for assets som ikke har fått det enda.
  const warning = await db.select({
    id: assets.id, tenantId: assets.tenantId, licenseExpiresAt: assets.licenseExpiresAt,
    filename: assets.filename, licenseType: assets.licenseType,
  }).from(assets)
    .where(and(
      isNull(assets.deletedAt),
      isNull(assets.licenseHiddenAt),
      isNull(assets.licenseExpiryWarningSentAt),
      sql`${assets.licenseExpiresAt} IS NOT NULL`,
      gte(assets.licenseExpiresAt, now),
      lte(assets.licenseExpiresAt, horizon),
    ))
    .limit(500);

  // Group by tenant så vi kan opprette én aggregert orb-varsling pr. tenant.
  const byTenant = new Map<string, typeof warning>();
  for (const w of warning) {
    const list = byTenant.get(w.tenantId) ?? [];
    list.push(w);
    byTenant.set(w.tenantId, list);
  }

  for (const [tenantId, items] of byTenant) {
    const ids = items.map((i) => i.id);
    await db.update(assets).set({ licenseExpiryWarningSentAt: now })
      .where(sql`${assets.id} = ANY(${ids})`);
    try {
      const { createOrbNotification } = await import("../../orb-memory");
      await createOrbNotification(
        "dam_license_expiring",
        "Bilde-lisenser utløper snart",
        `${items.length} bilde(r) har lisens som utløper innen 30 dager. Sjekk DAM → Lisenser.`,
        "warning",
        { tenantId, count: items.length },
      );
    } catch (err) {
      // Orb-notifikasjon er best-effort — audit-loggen er sannheten.
      logger.warn(TAG, "Orb-varsel feilet (best-effort)", { tenantId, err: String(err) });
    }
    for (const i of items) {
      await logAuditSystem({
        actor: "system:dam-license-expiry",
        action: "dam_license_expiry_warning",
        entityType: "asset",
        entityId: i.id,
        details: { tenantId, licenseExpiresAt: i.licenseExpiresAt, filename: i.filename },
      });
    }
  }

  if (expired.length > 0 || warning.length > 0) {
    logger.info(TAG, `License expiry: skjulte ${expired.length}, varslet ${warning.length}`);
  }
  return { warned: warning.length, hidden: expired.length };
}
