// Task #2297 — CRUD for bedriftskontoer + medlemmer.
// Alle by-id-funksjoner krever tenantId for scope-håndhevelse — uten det
// kan en admin på tenant A endre en konto på tenant B (IDOR).
import { and, eq, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  businessAccounts,
  businessUsers,
  type BusinessAccount,
  type BusinessUser,
  type InsertBusinessAccount,
  type InsertBusinessUser,
} from "@shared/schema";

function rowCount(res: unknown): number {
  return (res as { rowCount?: number | null })?.rowCount ?? 0;
}

export async function listBusinessAccounts(tenantId: string): Promise<BusinessAccount[]> {
  return db.select().from(businessAccounts)
    .where(eq(businessAccounts.tenantId, tenantId))
    .orderBy(desc(businessAccounts.createdAt));
}

export async function getBusinessAccount(id: string, tenantId: string): Promise<BusinessAccount | null> {
  const [row] = await db.select().from(businessAccounts)
    .where(and(eq(businessAccounts.id, id), eq(businessAccounts.tenantId, tenantId)))
    .limit(1);
  return row ?? null;
}

export async function createBusinessAccount(input: InsertBusinessAccount): Promise<BusinessAccount> {
  const [row] = await db.insert(businessAccounts).values(input).returning();
  return row;
}

export async function updateBusinessAccount(id: string, tenantId: string, patch: Partial<InsertBusinessAccount>): Promise<BusinessAccount | null> {
  // Aldri tillat at patch endrer tenantId — sjekk på tenantId i WHERE
  // sørger for at vi kun oppdaterer rader som faktisk hører til kalleren.
  const { tenantId: _ignore, ...safePatch } = patch;
  const [row] = await db.update(businessAccounts)
    .set({ ...safePatch, updatedAt: new Date() })
    .where(and(eq(businessAccounts.id, id), eq(businessAccounts.tenantId, tenantId)))
    .returning();
  return row ?? null;
}

export async function deleteBusinessAccount(id: string, tenantId: string): Promise<boolean> {
  const res = await db.delete(businessAccounts)
    .where(and(eq(businessAccounts.id, id), eq(businessAccounts.tenantId, tenantId)));
  return rowCount(res) > 0;
}

export async function listBusinessUsers(businessAccountId: string, tenantId: string): Promise<BusinessUser[]> {
  // Join via businessAccounts for tenant-scope.
  const rows = await db.select({ u: businessUsers })
    .from(businessUsers)
    .innerJoin(businessAccounts, eq(businessAccounts.id, businessUsers.businessAccountId))
    .where(and(eq(businessUsers.businessAccountId, businessAccountId), eq(businessAccounts.tenantId, tenantId)))
    .orderBy(desc(businessUsers.createdAt));
  return rows.map((r) => r.u);
}

export async function addBusinessUser(input: InsertBusinessUser, tenantId: string): Promise<BusinessUser | null> {
  // Verifiser at parent-kontoen tilhører tenant før innlegging.
  const parent = await getBusinessAccount(input.businessAccountId, tenantId);
  if (!parent) return null;
  const [row] = await db.insert(businessUsers).values(input).returning();
  return row;
}

async function businessUserBelongsToTenant(userId: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: businessUsers.id })
    .from(businessUsers)
    .innerJoin(businessAccounts, eq(businessAccounts.id, businessUsers.businessAccountId))
    .where(and(eq(businessUsers.id, userId), eq(businessAccounts.tenantId, tenantId)))
    .limit(1);
  return rows.length > 0;
}

export async function updateBusinessUser(id: string, tenantId: string, patch: Partial<InsertBusinessUser>): Promise<BusinessUser | null> {
  if (!(await businessUserBelongsToTenant(id, tenantId))) return null;
  const { businessAccountId: _ignore, ...safePatch } = patch;
  const [row] = await db.update(businessUsers).set(safePatch).where(eq(businessUsers.id, id)).returning();
  return row ?? null;
}

export async function removeBusinessUser(id: string, tenantId: string): Promise<boolean> {
  if (!(await businessUserBelongsToTenant(id, tenantId))) return false;
  const res = await db.delete(businessUsers).where(eq(businessUsers.id, id));
  return rowCount(res) > 0;
}

export async function findBusinessUsersForCustomer(customerId: string): Promise<BusinessUser[]> {
  return db.select().from(businessUsers)
    .where(and(eq(businessUsers.customerId, customerId), eq(businessUsers.isActive, true)));
}
