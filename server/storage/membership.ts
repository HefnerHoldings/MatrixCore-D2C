// Storage-funksjoner for Membership-modulen (Task #2299).
// Følger samme funksjonelle mønster som server/storage/sales-engine.ts:
// alle metoder eksporteres direkte og brukes via `* as membershipStore`.
//
// SIKKERHET: Alle "by id"-oppslag og mutasjoner krever eksplisitt
// tenantId-parameter. Filterene legger ALLTID `tenant_id = $tenantId` på
// WHERE — det er førstelinjeforsvaret mot IDOR/cross-tenant lekkasje.
// Returnerer null når raden ikke matcher tenanten — caller må håndtere
// 404, og bør ikke kunne se forskjell på "finnes ikke" vs "ikke din".

import { db } from "../db";
import { eq, and, desc, sql, inArray, type SQL } from "drizzle-orm";
import {
  membershipTiers, type MembershipTier, type InsertMembershipTier,
  tierFeatures, type TierFeature,
  memberships, type Membership, type InsertMembership,
  tierChanges, type InsertTierChange,
  membershipContentItems, type MembershipContentItem, type InsertMembershipContentItem,
  membershipContentProgress, type MembershipContentProgress,
  membershipContentCertificates, type MembershipContentCertificate,
  donationCampaigns, type DonationCampaign, type InsertDonationCampaign,
  donations, type Donation, type InsertDonation,
  taxReceipts, type TaxReceipt,
  communityLinks, type CommunityLink, type InsertCommunityLink,
  communityBridges, type CommunityBridge, type InsertCommunityBridge,
  membershipGifts, type MembershipGift, type InsertMembershipGift,
  membershipTransfers, type MembershipTransfer, type InsertMembershipTransfer,
} from "@shared/schema";

// Insert-input som har `tenantId` påkrevd. Brukes av routes som har
// resolvet tenantContext og fyller på serverside slik at klienten ikke
// kan overstyre tenant via body.
export type CreateTierInput = Omit<InsertMembershipTier, "tenantId"> & { tenantId: string };
export type CreateMembershipInput = Omit<InsertMembership, "tenantId"> & { tenantId: string };
export type CreateContentItemInput = Omit<InsertMembershipContentItem, "tenantId"> & { tenantId: string };
export type CreateDonationCampaignInput = Omit<InsertDonationCampaign, "tenantId"> & { tenantId: string };
export type CreateDonationInput = Omit<InsertDonation, "tenantId"> & { tenantId: string };
export type CreateCommunityLinkInput = Omit<InsertCommunityLink, "tenantId"> & { tenantId: string };

// ===== Tiers =====

export async function listTiers(tenantId: string, opts: { status?: string } = {}): Promise<MembershipTier[]> {
  const where = opts.status
    ? and(eq(membershipTiers.tenantId, tenantId), eq(membershipTiers.status, opts.status))
    : eq(membershipTiers.tenantId, tenantId);
  return db.select().from(membershipTiers).where(where).orderBy(membershipTiers.sortOrder);
}

export async function getTier(tenantId: string, id: string): Promise<MembershipTier | null> {
  const rows = await db.select().from(membershipTiers)
    .where(and(eq(membershipTiers.tenantId, tenantId), eq(membershipTiers.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createTier(input: CreateTierInput): Promise<MembershipTier> {
  const [row] = await db.insert(membershipTiers).values(input).returning();
  return row;
}

export async function updateTier(tenantId: string, id: string, patch: Partial<InsertMembershipTier>): Promise<MembershipTier | null> {
  // Strip evt. tenantId fra patch — caller skal ikke kunne flytte tier mellom tenants.
  const { tenantId: _drop, ...safe } = patch as Partial<InsertMembershipTier> & { tenantId?: string };
  const [row] = await db.update(membershipTiers)
    .set({ ...safe, updatedAt: new Date() })
    .where(and(eq(membershipTiers.tenantId, tenantId), eq(membershipTiers.id, id)))
    .returning();
  return row ?? null;
}

export async function archiveTier(tenantId: string, id: string): Promise<boolean> {
  const result = await db.update(membershipTiers)
    .set({ status: "archived", updatedAt: new Date() })
    .where(and(eq(membershipTiers.tenantId, tenantId), eq(membershipTiers.id, id)))
    .returning({ id: membershipTiers.id });
  return result.length > 0;
}

// ===== Tier features =====

export async function listTierFeatures(tenantId: string, tierId: string): Promise<TierFeature[]> {
  // JOIN inn tier for å håndheve tenant-eierskap.
  const rows = await db.select({
    id: tierFeatures.id,
    tierId: tierFeatures.tierId,
    featureKey: tierFeatures.featureKey,
    value: tierFeatures.value,
    createdAt: tierFeatures.createdAt,
  })
    .from(tierFeatures)
    .innerJoin(membershipTiers, eq(membershipTiers.id, tierFeatures.tierId))
    .where(and(eq(tierFeatures.tierId, tierId), eq(membershipTiers.tenantId, tenantId)));
  return rows;
}

export async function setTierFeatures(tenantId: string, tierId: string, features: Record<string, string>): Promise<boolean> {
  // Verifiser tier-eierskap først — ellers kan caller manipulere features
  // for andre tenants ved å gjette tier-id.
  const tier = await getTier(tenantId, tierId);
  if (!tier) return false;
  await db.transaction(async (tx) => {
    await tx.delete(tierFeatures).where(eq(tierFeatures.tierId, tierId));
    const rows = Object.entries(features).map(([featureKey, value]) => ({ tierId, featureKey, value }));
    if (rows.length > 0) await tx.insert(tierFeatures).values(rows);
  });
  return true;
}

// ===== Memberships =====

export async function listMemberships(tenantId: string, opts: { tierId?: string; status?: string; limit?: number } = {}): Promise<Membership[]> {
  const conditions: SQL[] = [eq(memberships.tenantId, tenantId)];
  if (opts.tierId) conditions.push(eq(memberships.tierId, opts.tierId));
  if (opts.status) conditions.push(eq(memberships.status, opts.status));
  return db.select().from(memberships)
    .where(and(...conditions))
    .orderBy(desc(memberships.startedAt))
    .limit(opts.limit ?? 200);
}

export async function getMembership(tenantId: string, id: string): Promise<Membership | null> {
  const rows = await db.select().from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getActiveMembershipForCustomer(tenantId: string, customerId: string): Promise<Membership | null> {
  const rows = await db.select().from(memberships)
    .where(and(
      eq(memberships.tenantId, tenantId),
      eq(memberships.customerId, customerId),
      inArray(memberships.status, ["trialing", "active", "past_due", "paused"]),
    ))
    .orderBy(desc(memberships.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function createMembership(input: CreateMembershipInput): Promise<Membership> {
  // Verifiser at tier tilhører samme tenant — hindrer kobling mellom tenants.
  const tier = await getTier(input.tenantId, input.tierId);
  if (!tier) throw new Error("tier_not_in_tenant");
  const [row] = await db.insert(memberships).values(input).returning();
  return row;
}

export async function updateMembership(tenantId: string, id: string, patch: Partial<InsertMembership>): Promise<Membership | null> {
  const { tenantId: _drop, ...safe } = patch as Partial<InsertMembership> & { tenantId?: string };
  // Hvis tier byttes, krev at nytt tier også tilhører samme tenant.
  if (safe.tierId) {
    const tier = await getTier(tenantId, safe.tierId);
    if (!tier) throw new Error("tier_not_in_tenant");
  }
  const [row] = await db.update(memberships)
    .set({ ...safe, updatedAt: new Date() })
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, id)))
    .returning();
  return row ?? null;
}

export async function recordTierChange(input: InsertTierChange): Promise<void> {
  await db.insert(tierChanges).values(input);
}

// ===== Content items =====

export async function listContentItems(tenantId: string, opts: { frontId?: string; status?: string } = {}): Promise<MembershipContentItem[]> {
  const conditions: SQL[] = [eq(membershipContentItems.tenantId, tenantId)];
  if (opts.frontId) conditions.push(eq(membershipContentItems.frontId, opts.frontId));
  if (opts.status) conditions.push(eq(membershipContentItems.status, opts.status));
  return db.select().from(membershipContentItems)
    .where(and(...conditions))
    .orderBy(desc(membershipContentItems.publishedAt));
}

export async function getContentItem(tenantId: string, id: string): Promise<MembershipContentItem | null> {
  const rows = await db.select().from(membershipContentItems)
    .where(and(eq(membershipContentItems.tenantId, tenantId), eq(membershipContentItems.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getContentItemBySlug(tenantId: string, slug: string): Promise<MembershipContentItem | null> {
  const rows = await db.select().from(membershipContentItems)
    .where(and(eq(membershipContentItems.tenantId, tenantId), eq(membershipContentItems.slug, slug)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createContentItem(input: CreateContentItemInput): Promise<MembershipContentItem> {
  // Hvis minTier oppgis, må det tilhøre samme tenant.
  if (input.minTierId) {
    const tier = await getTier(input.tenantId, input.minTierId);
    if (!tier) throw new Error("min_tier_not_in_tenant");
  }
  const [row] = await db.insert(membershipContentItems).values(input).returning();
  return row;
}

export async function updateContentItem(tenantId: string, id: string, patch: Partial<InsertMembershipContentItem>): Promise<MembershipContentItem | null> {
  const { tenantId: _drop, ...safe } = patch as Partial<InsertMembershipContentItem> & { tenantId?: string };
  if (safe.minTierId) {
    const tier = await getTier(tenantId, safe.minTierId);
    if (!tier) throw new Error("min_tier_not_in_tenant");
  }
  const [row] = await db.update(membershipContentItems)
    .set({ ...safe, updatedAt: new Date() })
    .where(and(eq(membershipContentItems.tenantId, tenantId), eq(membershipContentItems.id, id)))
    .returning();
  return row ?? null;
}

// ===== Progress =====

export async function getProgress(customerId: string, contentId: string): Promise<MembershipContentProgress | null> {
  const rows = await db.select().from(membershipContentProgress)
    .where(and(eq(membershipContentProgress.customerId, customerId), eq(membershipContentProgress.contentId, contentId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertProgress(args: {
  customerId: string;
  contentId: string;
  progressPct: number;
  unitsCompleted: number;
}): Promise<MembershipContentProgress> {
  const completedAt = args.progressPct >= 100 ? new Date() : null;
  const [row] = await db.insert(membershipContentProgress)
    .values({
      customerId: args.customerId,
      contentId: args.contentId,
      progressPct: Math.max(0, Math.min(100, args.progressPct)),
      unitsCompleted: Math.max(0, args.unitsCompleted),
      completedAt,
    })
    .onConflictDoUpdate({
      target: [membershipContentProgress.customerId, membershipContentProgress.contentId],
      set: {
        progressPct: sql`GREATEST(${membershipContentProgress.progressPct}, EXCLUDED.progress_pct)`,
        unitsCompleted: sql`GREATEST(${membershipContentProgress.unitsCompleted}, EXCLUDED.units_completed)`,
        lastSeenAt: new Date(),
        completedAt: sql`COALESCE(${membershipContentProgress.completedAt}, EXCLUDED.completed_at)`,
      },
    })
    .returning();
  return row;
}

export async function listProgressForContent(tenantId: string, contentId: string): Promise<MembershipContentProgress[]> {
  // JOIN mot content for å håndheve tenant-eierskap.
  const rows = await db.select({
    id: membershipContentProgress.id,
    customerId: membershipContentProgress.customerId,
    contentId: membershipContentProgress.contentId,
    progressPct: membershipContentProgress.progressPct,
    unitsCompleted: membershipContentProgress.unitsCompleted,
    startedAt: membershipContentProgress.startedAt,
    lastSeenAt: membershipContentProgress.lastSeenAt,
    completedAt: membershipContentProgress.completedAt,
  })
    .from(membershipContentProgress)
    .innerJoin(membershipContentItems, eq(membershipContentItems.id, membershipContentProgress.contentId))
    .where(and(
      eq(membershipContentProgress.contentId, contentId),
      eq(membershipContentItems.tenantId, tenantId),
    ))
    .orderBy(desc(membershipContentProgress.lastSeenAt))
    .limit(500);
  return rows;
}

// ===== Certificates =====

export async function getCertificate(customerId: string, contentId: string): Promise<MembershipContentCertificate | null> {
  const rows = await db.select().from(membershipContentCertificates)
    .where(and(
      eq(membershipContentCertificates.customerId, customerId),
      eq(membershipContentCertificates.contentId, contentId),
    ))
    .limit(1);
  return rows[0] ?? null;
}

export async function createCertificate(args: {
  tenantId: string;
  customerId: string;
  contentId: string;
  recipientName: string;
  certificateNumber: string;
  pdfUrl: string | null;
}): Promise<MembershipContentCertificate> {
  const [row] = await db.insert(membershipContentCertificates).values(args).returning();
  return row;
}

// Task #2498 — patch pdfUrl etter at certificate-id er kjent (slik at
// vi kan signere verifikasjons-URL-en med id som payload).
export async function updateCertificatePdfUrl(id: string, pdfUrl: string): Promise<void> {
  await db.update(membershipContentCertificates)
    .set({ pdfUrl })
    .where(eq(membershipContentCertificates.id, id));
}

// Hent fremgang for alle gated content-elementer en kunde har sett.
// Brukes av storefront `/me/courses` for å vise progresjon-liste.
export async function listProgressForCustomer(customerId: string): Promise<MembershipContentProgress[]> {
  return db.select().from(membershipContentProgress)
    .where(eq(membershipContentProgress.customerId, customerId))
    .orderBy(desc(membershipContentProgress.lastSeenAt));
}

export async function listCertificatesForCustomer(tenantId: string, customerId: string): Promise<MembershipContentCertificate[]> {
  return db.select().from(membershipContentCertificates)
    .where(and(
      eq(membershipContentCertificates.tenantId, tenantId),
      eq(membershipContentCertificates.customerId, customerId),
    ))
    .orderBy(desc(membershipContentCertificates.issuedAt));
}

// ===== Donation campaigns =====

export async function listDonationCampaigns(tenantId: string): Promise<DonationCampaign[]> {
  return db.select().from(donationCampaigns)
    .where(eq(donationCampaigns.tenantId, tenantId))
    .orderBy(desc(donationCampaigns.createdAt));
}

export async function getDonationCampaign(tenantId: string, id: string): Promise<DonationCampaign | null> {
  const rows = await db.select().from(donationCampaigns)
    .where(and(eq(donationCampaigns.tenantId, tenantId), eq(donationCampaigns.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createDonationCampaign(input: CreateDonationCampaignInput): Promise<DonationCampaign> {
  const [row] = await db.insert(donationCampaigns).values(input).returning();
  return row;
}

export async function updateDonationCampaign(tenantId: string, id: string, patch: Partial<InsertDonationCampaign>): Promise<DonationCampaign | null> {
  const { tenantId: _drop, ...safe } = patch as Partial<InsertDonationCampaign> & { tenantId?: string };
  const [row] = await db.update(donationCampaigns)
    .set({ ...safe, updatedAt: new Date() })
    .where(and(eq(donationCampaigns.tenantId, tenantId), eq(donationCampaigns.id, id)))
    .returning();
  return row ?? null;
}

// ===== Donations =====

export async function createDonation(input: CreateDonationInput): Promise<Donation> {
  // Hvis kampanje oppgis, må den tilhøre samme tenant.
  if (input.campaignId) {
    const camp = await getDonationCampaign(input.tenantId, input.campaignId);
    if (!camp) throw new Error("campaign_not_in_tenant");
  }
  const [row] = await db.insert(donations).values(input).returning();
  return row;
}

export async function confirmDonation(tenantId: string, donationId: string, providerPaymentRef?: string): Promise<Donation | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(donations)
      .set({
        status: "confirmed",
        confirmedAt: new Date(),
        providerPaymentRef: providerPaymentRef ?? sql`provider_payment_ref`,
      })
      .where(and(
        eq(donations.tenantId, tenantId),
        eq(donations.id, donationId),
        eq(donations.status, "pending"),
      ))
      .returning();
    if (!row) return null;
    if (row.campaignId) {
      // Bump kampanjens raisedOre med faktisk donasjons-beløp. Tenant-
      // skopet er allerede sikret via JOIN-sjekken på donate-tidspunkt.
      await tx.update(donationCampaigns)
        .set({ raisedOre: sql`${donationCampaigns.raisedOre} + ${row.amountOre}`, updatedAt: new Date() })
        .where(and(
          eq(donationCampaigns.tenantId, tenantId),
          eq(donationCampaigns.id, row.campaignId),
        ));
    }
    return row;
  });
}

export async function listDonations(tenantId: string, opts: { campaignId?: string; year?: number; limit?: number } = {}): Promise<Donation[]> {
  const conditions: SQL[] = [eq(donations.tenantId, tenantId)];
  if (opts.campaignId) conditions.push(eq(donations.campaignId, opts.campaignId));
  if (opts.year) conditions.push(sql`EXTRACT(YEAR FROM ${donations.confirmedAt}) = ${opts.year}`);
  return db.select().from(donations)
    .where(and(...conditions))
    .orderBy(desc(donations.createdAt))
    .limit(opts.limit ?? 500);
}

export async function listConfirmedDonationsForYear(tenantId: string, customerId: string, year: number): Promise<Donation[]> {
  return db.select().from(donations)
    .where(and(
      eq(donations.tenantId, tenantId),
      eq(donations.customerId, customerId),
      eq(donations.status, "confirmed"),
      eq(donations.taxDeductible, true),
      sql`EXTRACT(YEAR FROM ${donations.confirmedAt}) = ${year}`,
    ));
}

// ===== Tax receipts =====

export async function getTaxReceipt(tenantId: string, customerId: string, year: number): Promise<TaxReceipt | null> {
  const rows = await db.select().from(taxReceipts)
    .where(and(
      eq(taxReceipts.tenantId, tenantId),
      eq(taxReceipts.customerId, customerId),
      eq(taxReceipts.year, year),
    )).limit(1);
  return rows[0] ?? null;
}

export async function listTaxReceipts(tenantId: string, year: number): Promise<TaxReceipt[]> {
  return db.select().from(taxReceipts)
    .where(and(eq(taxReceipts.tenantId, tenantId), eq(taxReceipts.year, year)))
    .orderBy(desc(taxReceipts.issuedAt));
}

export async function createTaxReceipt(args: {
  tenantId: string;
  customerId: string;
  year: number;
  totalAmountOre: number;
  donationCount: number;
  receiptNumber: string;
  recipientName: string;
  recipientEmail: string | null;
  pdfUrl: string | null;
}): Promise<TaxReceipt> {
  const [row] = await db.insert(taxReceipts).values(args).returning();
  // Stempl alle donasjoner med receipt-id slik at vi kan reprodusere.
  await db.update(donations)
    .set({ taxReceiptId: row.id })
    .where(and(
      eq(donations.tenantId, args.tenantId),
      eq(donations.customerId, args.customerId),
      eq(donations.status, "confirmed"),
      eq(donations.taxDeductible, true),
      sql`EXTRACT(YEAR FROM ${donations.confirmedAt}) = ${args.year}`,
    ));
  return row;
}

// ===== Community links =====

export async function listCommunityLinks(tenantId: string, customerId: string): Promise<CommunityLink[]> {
  return db.select().from(communityLinks)
    .where(and(
      eq(communityLinks.tenantId, tenantId),
      eq(communityLinks.customerId, customerId),
    ));
}

export async function upsertCommunityLink(input: CreateCommunityLinkInput): Promise<CommunityLink> {
  const [row] = await db.insert(communityLinks)
    .values(input)
    .onConflictDoUpdate({
      target: [communityLinks.tenantId, communityLinks.customerId, communityLinks.provider],
      set: {
        externalUserId: input.externalUserId,
        assignedRoles: input.assignedRoles ?? sql`assigned_roles`,
        status: input.status ?? "linked",
        lastSyncedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function listCommunityLinksByProvider(tenantId: string, provider: string): Promise<CommunityLink[]> {
  return db.select().from(communityLinks)
    .where(and(eq(communityLinks.tenantId, tenantId), eq(communityLinks.provider, provider)));
}

// ===== Community bridges (Task #2498) =====

export type CreateCommunityBridgeInput = Omit<InsertCommunityBridge, "tenantId"> & { tenantId: string };

export async function listCommunityBridges(tenantId: string): Promise<CommunityBridge[]> {
  return db.select().from(communityBridges)
    .where(eq(communityBridges.tenantId, tenantId))
    .orderBy(communityBridges.provider);
}

export async function getCommunityBridge(tenantId: string, provider: string): Promise<CommunityBridge | null> {
  const rows = await db.select().from(communityBridges)
    .where(and(eq(communityBridges.tenantId, tenantId), eq(communityBridges.provider, provider)))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertCommunityBridge(input: CreateCommunityBridgeInput): Promise<CommunityBridge> {
  const [row] = await db.insert(communityBridges)
    .values(input)
    .onConflictDoUpdate({
      target: [communityBridges.tenantId, communityBridges.provider],
      set: {
        label: input.label ?? sql`label`,
        baseUrl: input.baseUrl ?? sql`base_url`,
        config: input.config ?? sql`config`,
        status: input.status ?? "active",
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function deleteCommunityBridge(tenantId: string, provider: string): Promise<boolean> {
  const result = await db.delete(communityBridges)
    .where(and(eq(communityBridges.tenantId, tenantId), eq(communityBridges.provider, provider)))
    .returning({ id: communityBridges.id });
  return result.length > 0;
}

// Hent donor-historikk for én kunde (donor-profil i /min-side).
export async function listDonationsForCustomer(tenantId: string, customerId: string): Promise<Donation[]> {
  return db.select().from(donations)
    .where(and(eq(donations.tenantId, tenantId), eq(donations.customerId, customerId)))
    .orderBy(desc(donations.createdAt))
    .limit(500);
}

// Hent én sertifikat-rad for verifikasjons-endpoint. Slår direkte opp på
// id (ikke tenant-scopet — sertifikatet skal kunne verifiseres av
// hvem som helst som har URL-en + signaturen).
export async function getCertificateById(id: string): Promise<MembershipContentCertificate | null> {
  const rows = await db.select().from(membershipContentCertificates)
    .where(eq(membershipContentCertificates.id, id))
    .limit(1);
  return rows[0] ?? null;
}

// Liste tenants med non-profit-flagg satt i settings.nonProfit = true.
// Brukes av tax-receipt-batch-jobben.
export async function listNonProfitTenants(): Promise<Array<{ id: string; settings: Record<string, unknown> | null }>> {
  const result = await db.execute(
    sql`SELECT id, settings FROM tenants WHERE COALESCE((settings->>'nonProfit')::boolean, false) = true AND status = 'active'`,
  );
  const rows = (result as { rows: Array<{ id: string; settings: Record<string, unknown> | null }> }).rows ?? [];
  return rows;
}

// Persistert XML-snapshot av Skatteetaten-export. Skrevet både fra
// admin-trigget export og scheduler-jobben. Aldri overskrives.
export async function saveTaxReportArtifact(args: {
  tenantId: string;
  year: number;
  receiptCount: number;
  totalAmountOre: number;
  source: "manual" | "scheduler";
  xml: string;
}): Promise<{ id: string }> {
  const result = await db.execute(
    sql`INSERT INTO tax_report_artifacts (tenant_id, year, receipt_count, total_amount_ore, source, xml)
        VALUES (${args.tenantId}, ${args.year}, ${args.receiptCount}, ${args.totalAmountOre}, ${args.source}, ${args.xml})
        RETURNING id`,
  );
  const rows = (result as { rows: Array<{ id: string }> }).rows ?? [];
  return { id: rows[0]?.id ?? "" };
}

export async function listTaxReportArtifacts(tenantId: string, year?: number): Promise<Array<{
  id: string; tenantId: string; year: number; receiptCount: number;
  totalAmountOre: number; source: string; xml: string; createdAt: Date;
}>> {
  const result = year !== undefined
    ? await db.execute(sql`SELECT id, tenant_id, year, receipt_count, total_amount_ore, source, xml, created_at FROM tax_report_artifacts WHERE tenant_id = ${tenantId} AND year = ${year} ORDER BY created_at DESC`)
    : await db.execute(sql`SELECT id, tenant_id, year, receipt_count, total_amount_ore, source, xml, created_at FROM tax_report_artifacts WHERE tenant_id = ${tenantId} ORDER BY created_at DESC LIMIT 200`);
  const rows = (result as { rows: Array<{
    id: string; tenant_id: string; year: number; receipt_count: number;
    total_amount_ore: number; source: string; xml: string; created_at: Date;
  }> }).rows ?? [];
  return rows.map((r) => ({
    id: r.id, tenantId: r.tenant_id, year: r.year,
    receiptCount: r.receipt_count, totalAmountOre: r.total_amount_ore,
    source: r.source, xml: r.xml, createdAt: r.created_at,
  }));
}

export async function getTaxReportArtifact(tenantId: string, id: string): Promise<{
  id: string; tenantId: string; year: number; xml: string;
} | null> {
  const result = await db.execute(
    sql`SELECT id, tenant_id, year, xml FROM tax_report_artifacts WHERE tenant_id = ${tenantId} AND id = ${id} LIMIT 1`,
  );
  const rows = (result as { rows: Array<{ id: string; tenant_id: string; year: number; xml: string }> }).rows ?? [];
  if (!rows[0]) return null;
  return { id: rows[0].id, tenantId: rows[0].tenant_id, year: rows[0].year, xml: rows[0].xml };
}

// Hent unike (customerId, recipientName, recipientEmail) fra confirmed
// donasjoner i et år for tenant. Brukes av tax-receipt-batch.
export async function listDonorsWithConfirmedDonationsInYear(tenantId: string, year: number): Promise<Array<{
  customerId: string;
  donorName: string | null;
  donorEmail: string | null;
}>> {
  const result = await db.execute(
    sql`SELECT DISTINCT customer_id, donor_name, donor_email FROM donations
        WHERE tenant_id = ${tenantId}
          AND status = 'confirmed'
          AND tax_deductible = true
          AND customer_id IS NOT NULL
          AND EXTRACT(YEAR FROM confirmed_at) = ${year}`,
  );
  const rows = (result as { rows: Array<{ customer_id: string; donor_name: string | null; donor_email: string | null }> }).rows ?? [];
  return rows.map((r) => ({
    customerId: r.customer_id,
    donorName: r.donor_name,
    donorEmail: r.donor_email,
  }));
}

// =====================================================================
// Membership gifts — Task #2754.
// =====================================================================

export type CreateMembershipGiftInput = Omit<InsertMembershipGift, "tenantId"> & { tenantId: string };

export async function createGift(input: CreateMembershipGiftInput): Promise<MembershipGift> {
  const rows = await db.insert(membershipGifts).values(input).returning();
  return rows[0];
}

export async function getGiftById(tenantId: string, id: string): Promise<MembershipGift | null> {
  const rows = await db.select().from(membershipGifts)
    .where(and(eq(membershipGifts.tenantId, tenantId), eq(membershipGifts.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getGiftByToken(token: string): Promise<MembershipGift | null> {
  const rows = await db.select().from(membershipGifts)
    .where(eq(membershipGifts.claimToken, token))
    .limit(1);
  return rows[0] ?? null;
}

export async function listGifts(tenantId: string, opts: { fromCustomerId?: string; status?: string; limit?: number } = {}): Promise<MembershipGift[]> {
  const conds: SQL[] = [eq(membershipGifts.tenantId, tenantId)];
  if (opts.fromCustomerId) conds.push(eq(membershipGifts.fromCustomerId, opts.fromCustomerId));
  if (opts.status) conds.push(eq(membershipGifts.status, opts.status));
  return db.select().from(membershipGifts)
    .where(and(...conds))
    .orderBy(desc(membershipGifts.createdAt))
    .limit(opts.limit ?? 200);
}

export async function updateGift(tenantId: string, id: string, patch: Partial<InsertMembershipGift>): Promise<MembershipGift | null> {
  const rows = await db.update(membershipGifts)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(membershipGifts.tenantId, tenantId), eq(membershipGifts.id, id)))
    .returning();
  return rows[0] ?? null;
}

// =====================================================================
// Membership transfers — Task #2754.
// =====================================================================

export type CreateMembershipTransferInput = Omit<InsertMembershipTransfer, "tenantId"> & { tenantId: string };

export async function createTransfer(input: CreateMembershipTransferInput): Promise<MembershipTransfer> {
  const rows = await db.insert(membershipTransfers).values(input).returning();
  return rows[0];
}

export async function getTransferByToken(token: string): Promise<MembershipTransfer | null> {
  const rows = await db.select().from(membershipTransfers)
    .where(eq(membershipTransfers.claimToken, token))
    .limit(1);
  return rows[0] ?? null;
}

export async function getTransferById(tenantId: string, id: string): Promise<MembershipTransfer | null> {
  const rows = await db.select().from(membershipTransfers)
    .where(and(eq(membershipTransfers.tenantId, tenantId), eq(membershipTransfers.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listTransfersForCustomer(tenantId: string, customerId: string): Promise<MembershipTransfer[]> {
  return db.select().from(membershipTransfers)
    .where(and(eq(membershipTransfers.tenantId, tenantId), eq(membershipTransfers.fromCustomerId, customerId)))
    .orderBy(desc(membershipTransfers.createdAt))
    .limit(100);
}

export async function updateTransfer(tenantId: string, id: string, patch: Partial<InsertMembershipTransfer>): Promise<MembershipTransfer | null> {
  const rows = await db.update(membershipTransfers)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(membershipTransfers.tenantId, tenantId), eq(membershipTransfers.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function reassignMembershipCustomer(tenantId: string, membershipId: string, newCustomerId: string): Promise<Membership | null> {
  const rows = await db.update(memberships)
    .set({ customerId: newCustomerId, updatedAt: new Date() })
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, membershipId)))
    .returning();
  return rows[0] ?? null;
}
