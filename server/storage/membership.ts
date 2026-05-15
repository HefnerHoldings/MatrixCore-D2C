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
