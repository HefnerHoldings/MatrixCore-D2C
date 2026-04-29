import { db } from "../db";
import {
  customerLoginCodes,
  customerLoginAttempts,
  type CustomerLoginCode,
} from "@shared/schema";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";

export const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_VERIFY_ATTEMPTS = 5;
export const REQUEST_LIMIT_PER_HOUR_PER_PHONE = 5;
export const REQUEST_LIMIT_PER_HOUR_PER_EMAIL = 5;
export const REQUEST_LIMIT_PER_HOUR_PER_IP = 20;

export type LoginChannel = "sms" | "email";

export interface LoginIdentifier {
  channel: LoginChannel;
  phone?: string | null;
  email?: string | null;
}

function identifierColumns(id: LoginIdentifier) {
  return {
    phone: id.channel === "sms" ? id.phone ?? null : null,
    email: id.channel === "email" ? id.email ?? null : null,
    channel: id.channel,
  };
}

function identifierWhereClause(id: LoginIdentifier) {
  if (id.channel === "sms") {
    if (!id.phone) throw new Error("phone required for sms channel");
    return and(
      eq(customerLoginCodes.channel, "sms"),
      eq(customerLoginCodes.phone, id.phone),
    )!;
  }
  if (!id.email) throw new Error("email required for email channel");
  return and(
    eq(customerLoginCodes.channel, "email"),
    eq(customerLoginCodes.email, id.email),
  )!;
}

export async function createLoginCode(params: {
  identifier: LoginIdentifier;
  rawCode: string;
  ipAddress?: string;
}): Promise<CustomerLoginCode> {
  const expiresAt = new Date(Date.now() + CODE_LIFETIME_MS);
  const codeHash = await bcrypt.hash(params.rawCode, 10);
  const [row] = await db
    .insert(customerLoginCodes)
    .values({
      ...identifierColumns(params.identifier),
      codeHash,
      expiresAt,
      ipAddress: params.ipAddress ?? null,
    })
    .returning();
  return row;
}

export async function getActiveCodeFor(
  identifier: LoginIdentifier,
): Promise<CustomerLoginCode | undefined> {
  const now = new Date();
  const [row] = await db
    .select()
    .from(customerLoginCodes)
    .where(
      and(
        identifierWhereClause(identifier),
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

export async function expireExistingCodesFor(
  identifier: LoginIdentifier,
): Promise<void> {
  // When a new code is requested, mark all previous unconsumed codes as
  // consumed so that only one code is active at a time per identifier.
  await db
    .update(customerLoginCodes)
    .set({ consumedAt: new Date() })
    .where(
      and(
        identifierWhereClause(identifier),
        isNull(customerLoginCodes.consumedAt),
      ),
    );
}

export async function logAttempt(params: {
  identifier: LoginIdentifier;
  ipAddress?: string;
  kind: "request" | "verify" | "logout";
  success: boolean;
  reason?: string;
}): Promise<void> {
  try {
    await db.insert(customerLoginAttempts).values({
      phone: params.identifier.channel === "sms" ? params.identifier.phone ?? null : null,
      email: params.identifier.channel === "email" ? params.identifier.email ?? null : null,
      channel: params.identifier.channel,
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
  email?: string;
  ipAddress?: string;
  withinMs: number;
}): Promise<number> {
  const since = new Date(Date.now() - opts.withinMs);
  const conditions = [
    eq(customerLoginAttempts.kind, "request"),
    gte(customerLoginAttempts.createdAt, since),
  ];
  if (opts.phone) conditions.push(eq(customerLoginAttempts.phone, opts.phone));
  if (opts.email) conditions.push(eq(customerLoginAttempts.email, opts.email));
  if (opts.ipAddress) conditions.push(eq(customerLoginAttempts.ipAddress, opts.ipAddress));
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(customerLoginAttempts)
    .where(and(...conditions));
  return row?.c ?? 0;
}

export function generateNumericCode(length = 6): string {
  let s = "";
  for (let i = 0; i < length; i++) s += randomInt(0, 10).toString();
  return s;
}

export async function verifyCodeMatches(rawCode: string, hash: string): Promise<boolean> {
  return bcrypt.compare(rawCode, hash);
}

// ---------- Backwards-compatible thin wrappers ----------
//
// Older call-sites used the phone-only API. The wrappers below preserve
// those signatures so we don't have to rewrite every caller in this change.

export async function getActiveCodeForPhone(
  phone: string,
): Promise<CustomerLoginCode | undefined> {
  return getActiveCodeFor({ channel: "sms", phone });
}

export async function expireExistingCodesForPhone(phone: string): Promise<void> {
  return expireExistingCodesFor({ channel: "sms", phone });
}
