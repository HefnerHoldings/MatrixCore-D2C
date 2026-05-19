// Task #2873 — KYC-gate for payout-utbetaling.
// En vendor anses "KYC-komplett" når:
//   - Status er "active" (admin-godkjent),
//   - Stripe-konto har payouts_enabled,
//   - Minst én godkjent KYC-doc av kindene company_registration + owner_id.
// `payoutHoldReason` på vendor-raden overstyrer alltid (manuell blokk).

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { vendors, vendorKycDocs, type Vendor } from "@shared/schema";

export interface KycCheckResult {
  ok: boolean;
  reason?: string;
  missing?: string[];
}

const REQUIRED_KINDS = ["company_registration", "owner_id"] as const;

export async function checkVendorKyc(vendor: Vendor): Promise<KycCheckResult> {
  if (vendor.payoutHoldReason) {
    return { ok: false, reason: `Manuell blokk: ${vendor.payoutHoldReason}` };
  }
  if (vendor.status !== "active") {
    return { ok: false, reason: `Vendor-status er ${vendor.status} (krever 'active')` };
  }
  if (!vendor.stripeAccountId) {
    return { ok: false, reason: "Vendor mangler Stripe Connect-konto" };
  }
  if (!vendor.stripePayoutsEnabled) {
    return { ok: false, reason: "Stripe-konto har ikke payouts_enabled" };
  }
  const docs = await db.select({ kind: vendorKycDocs.kind, status: vendorKycDocs.status })
    .from(vendorKycDocs)
    .where(eq(vendorKycDocs.vendorId, vendor.id));
  const approved = new Set(docs.filter((d) => d.status === "approved").map((d) => d.kind));
  const missing = REQUIRED_KINDS.filter((k) => !approved.has(k));
  if (missing.length > 0) {
    return { ok: false, reason: `Mangler godkjente KYC-dokumenter`, missing: missing.slice() };
  }
  return { ok: true };
}

/**
 * Markerer `kyc_completed_at` på vendor-raden første gang gaten er ok.
 * Idempotent: ingen update hvis allerede satt.
 */
export async function maybeMarkVendorKycCompleted(vendorId: string): Promise<void> {
  const rows = await db.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  const vendor = rows[0];
  if (!vendor || vendor.kycCompletedAt) return;
  const check = await checkVendorKyc(vendor);
  if (!check.ok) return;
  await db.update(vendors)
    .set({ kycCompletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(vendors.id, vendorId), isNull(vendors.kycCompletedAt)));
}
