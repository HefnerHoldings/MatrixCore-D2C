import { db } from "../db";
import {
  customerLoginCodes,
  customerLoginAttempts,
  type CustomerLoginCode,
} from "@shared/schema";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";

export const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_VERIFY_ATTEMPTS = 5;
export const REQUEST_LIMIT_PER_HOUR_PER_PHONE = 5;
export const REQUEST_LIMIT_PER_HOUR_PER_IP = 20;

export async function createLoginCode(params: {
  phone: string;
  rawCode: string;
  ipAddress?: string;
}): Promise<CustomerLoginCode> {
  const expiresAt = new Date(Date.now() + CODE_LIFETIME_MS);
  const codeHash = await bcrypt.hash(params.rawCode, 10);
  const [row] = await db
    .insert(customerLoginCodes)
    .values({
      phone: params.phone,
      codeHash,
      expiresAt,
      ipAddress: params.ipAddress ?? null,
    })
    .returning();
  return row;
}

export async function getActiveCodeForPhone(phone: string): Promise<CustomerLoginCode | undefined> {
  const now = new Date();
  const [row] = await db
    .select()
    .from(customerLoginCodes)
    .where(
      and(
        eq(customerLoginCodes.phone, phone),
        isNull(customerLoginCodes.consumedAt),
        gte(customerLoginCodes.expiresAt, now),
      ),
    )
    .orderBy(desc(customerLoginCodes.createdAt))
    .limit(1);
  return row;
}

export async function incrementCodeAttempts(id: string): Promise<number> {
  const [row] = await db
    .update(customerLoginCodes)
    .set({ attempts: sql`${customerLoginCodes.attempts} + 1` })
    .where(eq(customerLoginCodes.id, id))
    .returning({ attempts: customerLoginCodes.attempts });
  return row?.attempts ?? 0;
}

export async function consumeCode(id: string): Promise<void> {
  await db
    .update(customerLoginCodes)
    .set({ consumedAt: new Date() })
    .where(eq(customerLoginCodes.id, id));
}

export async function expireExistingCodesForPhone(phone: string): Promise<void> {
  // When a new code is requested, mark all previous unconsumed codes as
  // consumed so that only one code is active at a time.
  await db
    .update(customerLoginCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(customerLoginCodes.phone, phone), isNull(customerLoginCodes.consumedAt)));
}

export async function logAttempt(params: {
  phone: string;
  ipAddress?: string;
  kind: "request" | "verify" | "logout";
  success: boolean;
  reason?: string;
}): Promise<void> {
  try {
    await db.insert(customerLoginAttempts).values({
      phone: params.phone,
      ipAddress: params.ipAddress ?? null,
      kind: params.kind,
      success: params.success,
      reason: params.reason ?? null,
    });
  } catch (err) {
    console.error("[CustomerPortal] Failed to log attempt:", err);
  }
}

export async function countRecentRequests(opts: {
  phone?: string;
  ipAddress?: string;
  withinMs: number;
}): Promise<number> {
  const since = new Date(Date.now() - opts.withinMs);
  const conditions = [
    eq(customerLoginAttempts.kind, "request"),
    gte(customerLoginAttempts.createdAt, since),
  ];
  if (opts.phone) conditions.push(eq(customerLoginAttempts.phone, opts.phone));
  if (opts.ipAddress) conditions.push(eq(customerLoginAttempts.ipAddress, opts.ipAddress));
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(customerLoginAttempts)
    .where(and(...conditions));
  return row?.c ?? 0;
}

export function generateNumericCode(length = 6): string {
  const { randomInt } = require("crypto") as typeof import("crypto");
  let s = "";
  for (let i = 0; i < length; i++) s += randomInt(0, 10).toString();
  return s;
}

export async function verifyCodeMatches(rawCode: string, hash: string): Promise<boolean> {
  return bcrypt.compare(rawCode, hash);
}
