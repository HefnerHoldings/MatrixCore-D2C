// Task #2492 — Marketplace MVP-1: vendor-CRUD, KYC og kommisjons-regler.
// Multi-tenant: alle queries scoper på tenant_id. Caller-laget (admin-route)
// må bruke `tenantIdFor(req)` og verifisere at vendor tilhører tenant før
// mutasjoner.

import { and, eq, desc, isNull } from "drizzle-orm";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../../db";
import {
  vendors,
  vendorUsers,
  vendorKycDocs,
  vendorCommissionRules,
  type Vendor,
  type InsertVendor,
  type VendorUser,
  type VendorKycDoc,
  type VendorCommissionRule,
  type InsertVendorCommissionRule,
} from "@shared/schema";
import { validateIban, validateBic } from "./iban";

// Task #2763 — bank-sjekk: valider IBAN/BIC før insert/update.
function validateBankFields(patch: { iban?: string | null; bic?: string | null }):
  { ok: true; iban: string | null; bic: string | null } | { ok: false; reason: string } {
  let iban: string | null = patch.iban ?? null;
  let bic: string | null = patch.bic ?? null;
  if (iban) {
    const r = validateIban(iban);
    if (!r.ok) return { ok: false, reason: r.reason ?? "Ugyldig IBAN" };
    iban = r.normalized ?? iban;
  }
  if (bic) {
    const r = validateBic(bic);
    if (!r.ok) return { ok: false, reason: r.reason ?? "Ugyldig BIC" };
    bic = r.normalized ?? bic;
  }
  return { ok: true, iban, bic };
}

export class VendorValidationError extends Error {
  constructor(message: string) { super(message); this.name = "VendorValidationError"; }
}

export async function listVendors(tenantId: string): Promise<Vendor[]> {
  return db.select().from(vendors)
    .where(eq(vendors.tenantId, tenantId))
    .orderBy(desc(vendors.createdAt));
}

export async function getVendor(id: string, tenantId: string): Promise<Vendor | null> {
  const rows = await db.select().from(vendors)
    .where(and(eq(vendors.id, id), eq(vendors.tenantId, tenantId))).limit(1);
  return rows[0] ?? null;
}

export async function getVendorBySlug(slug: string, tenantId: string): Promise<Vendor | null> {
  const rows = await db.select().from(vendors)
    .where(and(eq(vendors.slug, slug), eq(vendors.tenantId, tenantId))).limit(1);
  return rows[0] ?? null;
}

export async function createVendor(input: InsertVendor): Promise<Vendor> {
  const bank = validateBankFields({ iban: input.iban ?? null, bic: input.bic ?? null });
  if (!bank.ok) throw new VendorValidationError(bank.reason);
  const [row] = await db.insert(vendors).values({ ...input, iban: bank.iban, bic: bank.bic }).returning();
  return row;
}

export async function updateVendor(
  id: string,
  tenantId: string,
  patch: Partial<InsertVendor>,
): Promise<Vendor | null> {
  const next: Partial<InsertVendor> = { ...patch };
  if (patch.iban !== undefined || patch.bic !== undefined) {
    const bank = validateBankFields({
      iban: patch.iban ?? null,
      bic: patch.bic ?? null,
    });
    if (!bank.ok) throw new VendorValidationError(bank.reason);
    if (patch.iban !== undefined) next.iban = bank.iban;
    if (patch.bic !== undefined) next.bic = bank.bic;
  }
  const [row] = await db.update(vendors)
    .set({ ...next, updatedAt: new Date() })
    .where(and(eq(vendors.id, id), eq(vendors.tenantId, tenantId)))
    .returning();
  return row ?? null;
}

export async function setVendorStatus(
  id: string,
  tenantId: string,
  status: Vendor["status"],
  rejectedReason?: string | null,
): Promise<Vendor | null> {
  const [row] = await db.update(vendors)
    .set({ status, rejectedReason: rejectedReason ?? null, updatedAt: new Date() })
    .where(and(eq(vendors.id, id), eq(vendors.tenantId, tenantId)))
    .returning();
  return row ?? null;
}

export async function setStripeAccount(
  id: string,
  tenantId: string,
  data: { stripeAccountId: string; chargesEnabled: boolean; payoutsEnabled: boolean },
): Promise<Vendor | null> {
  const [row] = await db.update(vendors)
    .set({
      stripeAccountId: data.stripeAccountId,
      stripeChargesEnabled: data.chargesEnabled,
      stripePayoutsEnabled: data.payoutsEnabled,
      updatedAt: new Date(),
    })
    .where(and(eq(vendors.id, id), eq(vendors.tenantId, tenantId)))
    .returning();
  return row ?? null;
}

// -------------------------------------------------------------------
// Vendor users — invite-flow + login.
// -------------------------------------------------------------------

export async function listVendorUsers(vendorId: string): Promise<VendorUser[]> {
  return db.select().from(vendorUsers)
    .where(eq(vendorUsers.vendorId, vendorId))
    .orderBy(desc(vendorUsers.createdAt));
}

export async function inviteVendorUser(
  vendorId: string,
  email: string,
  role: VendorUser["role"] = "owner",
): Promise<{ user: VendorUser; inviteToken: string }> {
  const inviteToken = crypto.randomBytes(24).toString("hex");
  const inviteExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const [user] = await db.insert(vendorUsers).values({
    vendorId,
    email: email.toLowerCase(),
    role,
    inviteToken,
    inviteExpiresAt,
    isActive: true,
  } as VendorUser).returning();
  return { user, inviteToken };
}

export async function setVendorUserPassword(
  inviteToken: string,
  password: string,
): Promise<VendorUser | null> {
  const rows = await db.select().from(vendorUsers)
    .where(eq(vendorUsers.inviteToken, inviteToken)).limit(1);
  const user = rows[0];
  if (!user) return null;
  if (user.inviteExpiresAt && user.inviteExpiresAt < new Date()) return null;
  const hash = await bcrypt.hash(password, 10);
  const [updated] = await db.update(vendorUsers)
    .set({
      passwordHash: hash,
      inviteToken: null,
      inviteExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(eq(vendorUsers.id, user.id))
    .returning();
  return updated ?? null;
}

export async function authenticateVendorUser(
  email: string,
  password: string,
): Promise<{ user: VendorUser; vendor: Vendor } | null> {
  const rows = await db.select().from(vendorUsers)
    .where(eq(vendorUsers.email, email.toLowerCase())).limit(1);
  const user = rows[0];
  if (!user || !user.passwordHash || !user.isActive) return null;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  const vRows = await db.select().from(vendors).where(eq(vendors.id, user.vendorId)).limit(1);
  const vendor = vRows[0];
  if (!vendor || vendor.status === "suspended" || vendor.status === "rejected") return null;
  await db.update(vendorUsers).set({ lastLoginAt: new Date() }).where(eq(vendorUsers.id, user.id));
  return { user, vendor };
}

// -------------------------------------------------------------------
// KYC docs.
// -------------------------------------------------------------------

export async function listKycDocs(vendorId: string): Promise<VendorKycDoc[]> {
  return db.select().from(vendorKycDocs)
    .where(eq(vendorKycDocs.vendorId, vendorId))
    .orderBy(desc(vendorKycDocs.createdAt));
}

export async function uploadKycDoc(
  input: Omit<VendorKycDoc, "id" | "createdAt" | "reviewedBy" | "reviewedAt" | "reviewerNote">,
): Promise<VendorKycDoc> {
  const [row] = await db.insert(vendorKycDocs).values(input as VendorKycDoc).returning();
  return row;
}

export async function reviewKycDoc(
  id: string,
  decision: "approved" | "rejected",
  reviewerId: string,
  note?: string | null,
): Promise<VendorKycDoc | null> {
  const [row] = await db.update(vendorKycDocs)
    .set({
      status: decision,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
      reviewerNote: note ?? null,
    })
    .where(eq(vendorKycDocs.id, id))
    .returning();
  return row ?? null;
}

export async function listPendingKyc(tenantId: string): Promise<Array<VendorKycDoc & { vendorName: string }>> {
  const rows = await db.select({
    doc: vendorKycDocs,
    vendorName: vendors.name,
  }).from(vendorKycDocs)
    .innerJoin(vendors, eq(vendorKycDocs.vendorId, vendors.id))
    .where(and(eq(vendors.tenantId, tenantId), eq(vendorKycDocs.status, "uploaded")))
    .orderBy(desc(vendorKycDocs.createdAt));
  return rows.map((r) => ({ ...r.doc, vendorName: r.vendorName }));
}

// -------------------------------------------------------------------
// Commission rules.
// -------------------------------------------------------------------

export async function listCommissionRules(
  tenantId: string,
  vendorId?: string,
): Promise<VendorCommissionRule[]> {
  const conds = vendorId
    ? and(eq(vendorCommissionRules.tenantId, tenantId), eq(vendorCommissionRules.vendorId, vendorId))
    : eq(vendorCommissionRules.tenantId, tenantId);
  return db.select().from(vendorCommissionRules).where(conds)
    .orderBy(desc(vendorCommissionRules.createdAt));
}

export async function upsertCommissionRule(
  input: InsertVendorCommissionRule,
): Promise<VendorCommissionRule> {
  // Task #2873 — regelen kan være på produkt-, kategori- eller vendor-
  // default-nivå. Vi finner eksisterende rad manuelt på den mest
  // spesifikke nøkkelen som er satt, slik at vi ikke krasjer mot
  // unique-indexen `(vendor_id, category_slug)` som ikke dekker
  // `product_id`. Manuell upsert er enklere enn å innføre en partial
  // unique-index på productId her.
  const baseConds = [
    eq(vendorCommissionRules.tenantId, input.tenantId),
    eq(vendorCommissionRules.vendorId, input.vendorId),
  ];
  // Scope-presis matching: product-regel matcher KUN på productId,
  // category-regel matcher KUN på categorySlug, og vendor-default
  // matcher KUN rader hvor begge er NULL — slik at vi aldri overskriver
  // en mer-spesifikk regel når brukeren oppretter en bredere.
  const matchConds = input.productId
    ? [...baseConds, eq(vendorCommissionRules.productId, input.productId)]
    : input.categorySlug
      ? [
          ...baseConds,
          isNull(vendorCommissionRules.productId),
          eq(vendorCommissionRules.categorySlug, input.categorySlug),
        ]
      : [
          ...baseConds,
          isNull(vendorCommissionRules.productId),
          isNull(vendorCommissionRules.categorySlug),
        ];
  const existing = await db.select().from(vendorCommissionRules)
    .where(and(...matchConds)).limit(1);
  const patch = {
    commissionBps: input.commissionBps,
    notes: input.notes ?? null,
    isActive: input.isActive ?? true,
    productId: input.productId ?? null,
    categorySlug: input.categorySlug ?? null,
    minAmountOre: input.minAmountOre ?? 0,
    tierRules: input.tierRules ?? null,
    updatedAt: new Date(),
  };
  if (existing[0]) {
    const [row] = await db.update(vendorCommissionRules)
      .set(patch)
      .where(eq(vendorCommissionRules.id, existing[0].id))
      .returning();
    return row;
  }
  const [row] = await db.insert(vendorCommissionRules).values(input).returning();
  return row;
}

export async function deleteCommissionRule(id: string, tenantId: string): Promise<boolean> {
  const res = await db.delete(vendorCommissionRules)
    .where(and(eq(vendorCommissionRules.id, id), eq(vendorCommissionRules.tenantId, tenantId)));
  return ((res as unknown as { rowCount?: number }).rowCount ?? 0) > 0;
}
