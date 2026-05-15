// Task #2297 — Kjøps-godkjennings-kø.
import { and, eq, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  purchaseApprovals,
  businessUsers,
  businessAccounts,
  type PurchaseApproval,
  type InsertPurchaseApproval,
} from "@shared/schema";

export async function listPendingApprovals(tenantId: string): Promise<PurchaseApproval[]> {
  // Filtrer via JOIN på business_accounts for å scope til tenant.
  const rows = await db.select({ a: purchaseApprovals })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(businessAccounts.tenantId, tenantId), eq(purchaseApprovals.status, "pending")))
    .orderBy(desc(purchaseApprovals.requestedAt));
  return rows.map((r) => r.a);
}

export async function listApprovalsForAccount(businessAccountId: string, tenantId: string): Promise<PurchaseApproval[]> {
  const rows = await db.select({ a: purchaseApprovals })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(purchaseApprovals.businessAccountId, businessAccountId), eq(businessAccounts.tenantId, tenantId)))
    .orderBy(desc(purchaseApprovals.requestedAt));
  return rows.map((r) => r.a);
}

export async function createApprovalRequest(input: InsertPurchaseApproval): Promise<PurchaseApproval> {
  const [row] = await db.insert(purchaseApprovals).values(input).returning();
  return row;
}

async function approvalBelongsToTenant(approvalId: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: purchaseApprovals.id })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(purchaseApprovals.id, approvalId), eq(businessAccounts.tenantId, tenantId)))
    .limit(1);
  return rows.length > 0;
}

export async function decideApproval(input: {
  approvalId: string;
  tenantId: string;
  decidedByCustomerId: string;
  approve: boolean;
  comment?: string;
}): Promise<PurchaseApproval | null> {
  if (!(await approvalBelongsToTenant(input.approvalId, input.tenantId))) return null;
  const [row] = await db.update(purchaseApprovals)
    .set({
      status: input.approve ? "approved" : "rejected",
      decidedByCustomerId: input.decidedByCustomerId,
      decidedAt: new Date(),
      comment: input.comment ?? null,
    })
    .where(and(eq(purchaseApprovals.id, input.approvalId), eq(purchaseApprovals.status, "pending")))
    .returning();
  return row ?? null;
}

/**
 * Avgjør om en gitt innkjøper trenger godkjenning for et beløp.
 * Returnerer false hvis: (a) bedriften har approvalThresholdOre = 0,
 * (b) brukerens canApproveAboveOre dekker beløpet, eller
 * (c) brukeren har rolle 'admin' (kan alltid bestille direkte).
 */
export async function requiresApproval(input: {
  businessAccountId: string;
  customerId: string;
  amountOre: number;
}): Promise<boolean> {
  const [account] = await db.select().from(businessAccounts).where(eq(businessAccounts.id, input.businessAccountId)).limit(1);
  if (!account) return false;
  if (account.approvalThresholdOre <= 0) return false;
  if (input.amountOre < account.approvalThresholdOre) return false;
  const [member] = await db.select().from(businessUsers)
    .where(and(eq(businessUsers.businessAccountId, input.businessAccountId), eq(businessUsers.customerId, input.customerId)))
    .limit(1);
  if (!member || !member.isActive) return true;
  if (member.role === "admin") return false;
  if (member.canApproveAboveOre > 0 && input.amountOre <= member.canApproveAboveOre) return false;
  return true;
}
