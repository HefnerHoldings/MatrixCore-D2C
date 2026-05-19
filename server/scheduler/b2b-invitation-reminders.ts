// Task #2699 — daglig påminnelses-jobb for B2B-invitasjoner som nærmer
// seg utløp (14 dager TTL satt i `server/routes/storefront-b2b.ts`).
// Plukker pending-rader der `expires_at` er innen REMINDER_WINDOW_MS og
// `reminder_sent_at IS NULL`. Sender én reminder-e-post og setter
// `reminder_sent_at` for idempotens. I tillegg markerer vi rader hvor
// `expires_at < now` med `status='expired'` slik at lista i admin
// reflekterer faktisk status uten å vente på en separat opprydding.
//
// Original aksept-token er kun lagret som sha256-hash, så vi kan ikke
// regenerere accept-URL-en. Mottakeren henvises i e-posten til den
// opprinnelige invitasjons-e-posten eller til å be inviterer om en ny.

import { and, eq, gt, isNull, lte, lt, inArray } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  businessUserInvitations,
  businessAccounts,
  customers,
  type BusinessUserInvitation,
  type BusinessUserRole,
} from "@shared/schema";

const TAG = "B2bInvitationReminders";
const REMINDER_WINDOW_MS = 48 * 60 * 60 * 1000; // 48 timer før utløp
const BATCH = 200;

function roleLabel(role: string): string {
  switch (role as BusinessUserRole) {
    case "admin": return "Admin";
    case "purchaser": return "Innkjøper";
    case "viewer": return "Lesetilgang";
    default: return role;
  }
}

function formatExpiry(expiresAt: Date): string {
  return new Date(expiresAt).toLocaleDateString("nb-NO", {
    day: "2-digit", month: "long", year: "numeric",
  });
}

export interface B2bInvitationReminderSender {
  (params: {
    to: string;
    inviterName: string;
    companyName: string;
    roleLabel: string;
    expiresAt: string;
    invitationId: string;
  }): Promise<boolean>;
}

const defaultSender: B2bInvitationReminderSender = async (params) => {
  try {
    const { sendCustomerPortalEmail } = await import("../email");
    return await sendCustomerPortalEmail({
      to: params.to,
      templateType: "b2b_invitation_reminder",
      variables: {
        inviterName: params.inviterName,
        companyName: params.companyName,
        roleLabel: params.roleLabel,
        expiresAt: params.expiresAt,
      },
    });
  } catch (err) {
    logger.warn(TAG, "påminnelses-epost feilet", {
      err: err instanceof Error ? err.message : String(err),
      invitationId: params.invitationId,
    });
    return false;
  }
};

export interface B2bInvitationReminderResult {
  scanned: number;
  sent: number;
  skipped: number;
  failed: number;
  expired: number;
}

async function inviterDisplayName(customerId: string | null): Promise<string> {
  if (!customerId) return "En kollega";
  try {
    const [row] = await db
      .select({
        firstName: customers.firstName,
        lastName: customers.lastName,
        email: customers.email,
      })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!row) return "En kollega";
    const name = `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim();
    if (name) return name;
    return row.email ?? "En kollega";
  } catch {
    return "En kollega";
  }
}

// Marker alle pending-rader som har passert expiresAt som expired.
// Returnerer antall rader oppdatert.
async function markExpired(now: Date): Promise<number> {
  try {
    const rows = await db
      .update(businessUserInvitations)
      .set({ status: "expired" })
      .where(
        and(
          eq(businessUserInvitations.status, "pending"),
          lt(businessUserInvitations.expiresAt, now),
        ),
      )
      .returning({ id: businessUserInvitations.id });
    return rows.length;
  } catch (err) {
    logger.warn(TAG, "auto-expire feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

export async function processB2bInvitationReminders(
  now: Date = new Date(),
  opts: { sender?: B2bInvitationReminderSender } = {},
): Promise<B2bInvitationReminderResult> {
  const sender = opts.sender ?? defaultSender;

  // Steg 1: marker utløpte invitasjoner som expired. Gjøres før vi
  // henter reminder-kandidater slik at akkurat-utløpte rader ikke får
  // en "påminnelse" om noe som allerede er for sent.
  const expired = await markExpired(now);

  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_MS);

  let candidates: BusinessUserInvitation[];
  try {
    candidates = await db
      .select()
      .from(businessUserInvitations)
      .where(
        and(
          eq(businessUserInvitations.status, "pending"),
          isNull(businessUserInvitations.reminderSentAt),
          gt(businessUserInvitations.expiresAt, now),
          lte(businessUserInvitations.expiresAt, windowEnd),
        ),
      )
      .limit(BATCH);
  } catch (err) {
    logger.warn(TAG, "spørring feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0, expired };
  }

  if (candidates.length === 0) {
    if (expired > 0) {
      logger.info(TAG, `Auto-expired ${expired} pending invitations`);
    }
    return { scanned: 0, sent: 0, skipped: 0, failed: 0, expired };
  }

  // Forhåndshent bedrifts-navn i ett kall (unngår N+1).
  const accountIds = Array.from(new Set(candidates.map((c) => c.businessAccountId)));
  const accountNameById = new Map<string, string>();
  try {
    const rows = await db
      .select({ id: businessAccounts.id, name: businessAccounts.name })
      .from(businessAccounts)
      .where(inArray(businessAccounts.id, accountIds));
    for (const r of rows) accountNameById.set(r.id, r.name);
  } catch (err) {
    logger.warn(TAG, "konto-oppslag feilet", {
      err: err instanceof Error ? err.message : String(err),
    });
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const inv of candidates) {
    const email = inv.email?.trim();
    if (!email) {
      // Ingen mottaker = ingenting å sende. Marker for idempotens.
      try {
        await db
          .update(businessUserInvitations)
          .set({ reminderSentAt: now })
          .where(eq(businessUserInvitations.id, inv.id));
      } catch { /* ignore */ }
      skipped++;
      continue;
    }

    const companyName = accountNameById.get(inv.businessAccountId) ?? "bedriftskontoen";
    const inviterName = await inviterDisplayName(inv.invitedByCustomerId);

    let ok = false;
    try {
      ok = await sender({
        to: email,
        inviterName,
        companyName,
        roleLabel: roleLabel(inv.role),
        expiresAt: formatExpiry(inv.expiresAt),
        invitationId: inv.id,
      });
    } catch (err) {
      logger.warn(TAG, "påminnelses-epost feilet", {
        err: err instanceof Error ? err.message : String(err),
        invitationId: inv.id,
      });
      ok = false;
    }

    if (ok) {
      try {
        await db
          .update(businessUserInvitations)
          .set({ reminderSentAt: now })
          .where(eq(businessUserInvitations.id, inv.id));
        sent++;
      } catch (err) {
        logger.warn(TAG, "reminder_sent_at-oppdatering feilet", {
          err: err instanceof Error ? err.message : String(err),
          invitationId: inv.id,
        });
        // E-posten gikk ut — tell som sent. Dupe-risiko ved neste pass
        // er mindre ille enn å miste varselet.
        sent++;
      }
    } else {
      failed++;
    }
  }

  logger.info(
    TAG,
    `Reminders: scanned=${candidates.length} sent=${sent} skipped=${skipped} failed=${failed} expired=${expired}`,
  );
  return { scanned: candidates.length, sent, skipped, failed, expired };
}
