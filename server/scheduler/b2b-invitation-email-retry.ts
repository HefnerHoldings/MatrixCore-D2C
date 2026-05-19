// Task #2726 — bakgrunns-retry av B2B-invitasjons-e-poster som har
// `last_email_status='failed'`. Resend kan ha midlertidige feil (4xx/5xx,
// rate-limit, transient DNS) som tidligere krevde at admin manuelt
// trykket "Resend" på hver mislykket invitasjon. Denne jobben plukker
// pending-rader hvor siste forsøk feilet, og som ikke har overskredet
// `MAX_ATTEMPTS`, og prøver på nytt med eksponentiell backoff.
//
// Strategi:
//   - Backoff = BASE * 2^(attempts-1), startet 15 min, capset til 4 t.
//     Med BASE=15min: attempt 1 → 15min, 2 → 30min, 3 → 60min, 4 → 2t,
//     5 → 4t. Etter MAX_ATTEMPTS (default 5) stopper auto-retry og
//     overlater til manuell resend.
//   - Vi genererer nytt token + oppdaterer expiresAt (samme mønster
//     som manuell resend i routes/storefront-b2b.ts).
//   - sendB2bInvitationEmail dismisser åpne "feilet"-varsler hos
//     platform-admins når et forsøk til slutt lykkes.
//
// Idempotens: vi spør på `email_attempts < MAX_ATTEMPTS` og krever at
// `last_email_attempt_at + backoff <= now`. Selve send-helperen bumper
// `email_attempts` slik at neste tikk filtrerer korrekt.

import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import { randomBytes, createHash } from "node:crypto";
import { db } from "../db";
import { logger } from "../logger";
import {
  businessUserInvitations,
  BUSINESS_USER_ROLES,
  type BusinessUserInvitation,
  type BusinessUserRole,
} from "@shared/schema";
import { sendB2bInvitationEmail } from "../services/b2b/invitation-email";

const TAG = "B2bInvitationEmailRetry";

const INVITATION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 dager
const MAX_ATTEMPTS = 5;
const BACKOFF_BASE_MS = 15 * 60 * 1000; // 15 min
const BACKOFF_MAX_MS = 4 * 60 * 60 * 1000; // 4 timer
const BATCH = 100;

export function backoffForAttempts(attempts: number): number {
  // attempts = antall forsøk som ALLEREDE er gjennomført.
  // For første retry (attempts=1) venter vi BACKOFF_BASE_MS.
  const exp = Math.max(0, attempts - 1);
  const wait = BACKOFF_BASE_MS * Math.pow(2, exp);
  return Math.min(wait, BACKOFF_MAX_MS);
}

function hashInvitationToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function generateInvitationToken(): string {
  return randomBytes(24).toString("base64url");
}

function publicBaseUrl(): string {
  const env = (process.env.STOREFRONT_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  if (env) return env;
  // Scheduler kjører uten request-kontekst; faller tilbake til
  // STOREFRONT_ADMIN_BASE_URL eller en relativ /b2b-sti via tom base.
  // I praksis er STOREFRONT_PUBLIC_URL alltid satt i prod/staging.
  const admin = (process.env.STOREFRONT_ADMIN_BASE_URL ?? "").trim().replace(/\/+$/, "");
  return admin || "";
}

export interface B2bInvitationRetryResult {
  scanned: number;
  attempted: number;
  succeeded: number;
  failed: number;
  exhausted: number;
}

export async function processB2bInvitationEmailRetries(
  now: Date = new Date(),
): Promise<B2bInvitationRetryResult> {
  let candidates: BusinessUserInvitation[];
  try {
    candidates = await db
      .select()
      .from(businessUserInvitations)
      .where(and(
        eq(businessUserInvitations.status, "pending"),
        eq(businessUserInvitations.lastEmailStatus, "failed"),
        lt(businessUserInvitations.emailAttempts, MAX_ATTEMPTS),
        isNotNull(businessUserInvitations.lastEmailAttemptAt),
        sql`${businessUserInvitations.expiresAt} > ${now}`,
      ))
      .limit(BATCH);
  } catch (err) {
    logger.warn(TAG, "spørring feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, attempted: 0, succeeded: 0, failed: 0, exhausted: 0 };
  }

  if (candidates.length === 0) {
    return { scanned: 0, attempted: 0, succeeded: 0, failed: 0, exhausted: 0 };
  }

  const baseUrl = publicBaseUrl();
  if (!baseUrl) {
    logger.warn(TAG, "STOREFRONT_PUBLIC_URL ikke satt — hopper over retry-batch");
    return { scanned: candidates.length, attempted: 0, succeeded: 0, failed: 0, exhausted: 0 };
  }

  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  let exhausted = 0;

  for (const inv of candidates) {
    const attemptsSoFar = inv.emailAttempts ?? 0;
    const lastAt = inv.lastEmailAttemptAt;
    if (!lastAt) continue;

    const waitMs = backoffForAttempts(attemptsSoFar);
    const nextAllowed = new Date(lastAt.getTime() + waitMs);
    if (nextAllowed > now) continue; // backoff ikke utløpt enda

    const email = inv.email?.trim();
    if (!email) continue;

    // Generer nytt token + forleng utløp (samme som manuell resend).
    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const newExpiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
    try {
      await db.update(businessUserInvitations)
        .set({ tokenHash, expiresAt: newExpiresAt })
        .where(eq(businessUserInvitations.id, inv.id));
    } catch (err) {
      logger.warn(TAG, "kunne ikke rotere token før retry", {
        invitationId: inv.id,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    const role = (BUSINESS_USER_ROLES as readonly string[]).includes(inv.role)
      ? (inv.role as BusinessUserRole)
      : ("purchaser" as BusinessUserRole);

    attempted++;
    let result;
    try {
      result = await sendB2bInvitationEmail({
        invitationId: inv.id,
        to: email,
        rawToken,
        role,
        businessAccountId: inv.businessAccountId,
        tenantId: inv.tenantId,
        inviterCustomerId: inv.invitedByCustomerId ?? null,
        expiresAt: newExpiresAt,
        frontId: null,
        publicBaseUrl: baseUrl,
        attemptKind: "auto_retry",
      });
    } catch (err) {
      logger.warn(TAG, "send feilet hardt", {
        invitationId: inv.id,
        error: err instanceof Error ? err.message : String(err),
      });
      failed++;
      continue;
    }

    if (result.status === "sent" || result.status === "blocked_dev") {
      succeeded++;
    } else {
      failed++;
      // Etter denne kjøringen er attemptsSoFar+1 brukt; hvis det
      // matcher MAX_ATTEMPTS markerer vi som "uttømt" i loggen så
      // drift kan plukke det opp.
      if (attemptsSoFar + 1 >= MAX_ATTEMPTS) {
        exhausted++;
        logger.warn(TAG, "auto-retry uttømt — overlater til manuell resend", {
          invitationId: inv.id,
          attempts: attemptsSoFar + 1,
        });
      }
    }
  }

  logger.info(
    TAG,
    `Retry: scanned=${candidates.length} attempted=${attempted} ok=${succeeded} failed=${failed} exhausted=${exhausted}`,
  );
  return { scanned: candidates.length, attempted, succeeded, failed, exhausted };
}
