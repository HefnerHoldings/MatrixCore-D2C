// Task #2709 / Task #2726 — felles helper for å sende B2B-invitasjons-
// e-post og persistere leveringsstatus på `business_user_invitations`-
// raden. Brukt både fra invite/resend-rutene (synkront, returnerer status
// til admin-UI) og fra scheduler-retry-jobben (#2726) som forsøker på
// nytt automatisk ved transiente Resend-feil.
//
// Tidligere lå denne logikken inne i `server/routes/storefront-b2b.ts`
// og var koblet til `Request`-objektet for å hente public-base-URL.
// Den er nå løftet ut slik at scheduler-jobben kan kalle den uten å
// måtte bygge en `req`-shim. Rute-laget passerer fortsatt URL-en via
// `storefrontPublicBaseUrl(req)`.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  businessUserInvitations,
  businessAccounts,
  customers,
  type BusinessUserRole,
} from "@shared/schema";

const TAG = "B2bInvitationEmail";

export type EmailDeliveryStatus = "sent" | "failed" | "blocked_dev";
export interface EmailDeliveryResult {
  status: EmailDeliveryStatus;
  error: string | null;
  attemptedAt: Date;
  messageId: string | null;
}

function roleLabel(role: BusinessUserRole): string {
  switch (role) {
    case "admin": return "Admin";
    case "purchaser": return "Innkjøper";
    case "viewer": return "Lesetilgang";
    default: return role;
  }
}

async function inviterDisplayName(customerId: string | null): Promise<string> {
  if (!customerId) return "En kollega";
  try {
    const [row] = await db.select({
      firstName: customers.firstName,
      lastName: customers.lastName,
      email: customers.email,
    }).from(customers).where(eq(customers.id, customerId)).limit(1);
    if (!row) return "En kollega";
    const name = `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim();
    if (name) return name;
    return row.email ?? "En kollega";
  } catch {
    return "En kollega";
  }
}

async function notifyPlatformAdminsOfInviteFailure(input: {
  invitationId: string;
  businessAccountName: string;
  to: string;
  error: string | null;
  attemptKind: "invite" | "resend" | "auto_retry";
}): Promise<void> {
  try {
    const { users } = await import("@shared/schema/core");
    const { and: andOp, eq: eqOp, sql: sqlOp } = await import("drizzle-orm");
    const adminRows = await db
      .select({ id: users.id })
      .from(users)
      .where(andOp(
        eqOp(users.active, true),
        sqlOp`${users.role} IN ('superadmin','platform_super_admin')`,
      ));
    if (adminRows.length === 0) return;
    const { pushProactiveAlert } = await import("../../routes/core-orb");
    const titleByKind: Record<typeof input.attemptKind, string> = {
      invite: `B2B-invitasjon kunne ikke sendes`,
      resend: `B2B-invitasjon kunne ikke resendes`,
      auto_retry: `Auto-retry av B2B-invitasjon feilet`,
    };
    const title = titleByKind[input.attemptKind];
    const body = `Invitasjon til ${input.to} (${input.businessAccountName}) feilet${input.error ? `: ${input.error}` : ""}.`;
    await Promise.all(adminRows.map((r) =>
      pushProactiveAlert({
        userId: r.id,
        eventType: "b2b_invite_email_failed",
        title,
        body,
        severity: "error",
        priority: 1,
        entityType: "business_user_invitation",
        entityId: input.invitationId,
        payload: { attemptKind: input.attemptKind, to: input.to, error: input.error },
      }),
    ));
  } catch (err) {
    logger.warn(TAG, "kunne ikke hente platform-admins for invite-fail alert", {
      error: String(err),
    });
  }
}

// Task #2726 — markerer åpne platform-admin-varsler om invite-feil som
// dismissed når et senere forsøk lykkes. Lar admin slippe å rydde
// inboxen manuelt for hver konto som til slutt fikk e-posten.
export async function dismissInviteFailureAlerts(invitationId: string): Promise<number> {
  try {
    const { lexiProactiveAlerts } = await import("@shared/schema/lexi-orb");
    const rows = await db
      .update(lexiProactiveAlerts)
      .set({ dismissedAt: new Date() })
      .where(and(
        eq(lexiProactiveAlerts.entityType, "business_user_invitation"),
        eq(lexiProactiveAlerts.entityId, invitationId),
        eq(lexiProactiveAlerts.eventType, "b2b_invite_email_failed"),
        sql`${lexiProactiveAlerts.dismissedAt} IS NULL`,
      ))
      .returning({ id: lexiProactiveAlerts.id });
    return rows.length;
  } catch (err) {
    logger.warn(TAG, "kunne ikke dismisse invite-fail alerts", {
      invitationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

export interface SendB2bInvitationEmailInput {
  invitationId: string;
  to: string;
  rawToken: string;
  role: BusinessUserRole;
  businessAccountId: string;
  tenantId: string;
  inviterCustomerId: string | null;
  expiresAt: Date;
  frontId: string | null;
  publicBaseUrl: string;
  attemptKind: "invite" | "resend" | "auto_retry";
}

export async function sendB2bInvitationEmail(
  input: SendB2bInvitationEmailInput,
): Promise<EmailDeliveryResult> {
  const attemptedAt = new Date();
  const [account] = await db
    .select({ name: businessAccounts.name })
    .from(businessAccounts)
    .where(eq(businessAccounts.id, input.businessAccountId))
    .limit(1);
  const inviterName = await inviterDisplayName(input.inviterCustomerId);
  const baseUrl = input.publicBaseUrl.replace(/\/+$/, "");
  const acceptUrl = `${baseUrl}/b2b/invitasjon?token=${encodeURIComponent(input.rawToken)}`;

  let status: EmailDeliveryStatus;
  let error: string | null = null;
  let messageId: string | null = null;
  try {
    const result = await (await import("../../email")).sendCustomerPortalEmailWithMessageId({
      to: input.to,
      templateType: "b2b_invitation",
      variables: {
        inviterName,
        companyName: account?.name ?? "bedriftskontoen",
        roleLabel: roleLabel(input.role),
        acceptUrl,
        expiresAt: input.expiresAt.toLocaleDateString("nb-NO", {
          day: "2-digit", month: "long", year: "numeric",
        }),
      },
      frontId: input.frontId,
    });
    if (result.ok) {
      status = process.env.BLOCK_OUTBOUND_COMMS === "true" ? "blocked_dev" : "sent";
      messageId = result.messageId;
    } else {
      status = "failed";
      error = "E-post-leveransen feilet. Se communication_logs for detaljer.";
    }
  } catch (err) {
    status = "failed";
    error = err instanceof Error ? err.message : String(err);
  }

  try {
    await db
      .update(businessUserInvitations)
      .set({
        lastEmailStatus: status,
        lastEmailError: status === "failed" ? error : null,
        lastEmailAttemptAt: attemptedAt,
        lastEmailMessageId: messageId,
        emailAttempts: sql`${businessUserInvitations.emailAttempts} + 1`,
      })
      .where(eq(businessUserInvitations.id, input.invitationId));
  } catch (err) {
    logger.error(TAG, "Klarte ikke oppdatere e-post-status på invitasjon", {
      invitationId: input.invitationId,
      error: String(err),
    });
  }

  if (status === "failed") {
    logger.error(TAG, "b2b_invite_email_failed", {
      invitationId: input.invitationId,
      businessAccountId: input.businessAccountId,
      tenantId: input.tenantId,
      attemptKind: input.attemptKind,
      to: input.to,
      error,
    });
    notifyPlatformAdminsOfInviteFailure({
      invitationId: input.invitationId,
      businessAccountName: account?.name ?? "ukjent bedrift",
      to: input.to,
      error,
      attemptKind: input.attemptKind,
    }).catch((err) =>
      logger.warn(TAG, "platform-admin invite-fail alert mislyktes", { error: String(err) }),
    );
  } else if (status === "sent" || status === "blocked_dev") {
    // Task #2726 — rydd opp tidligere "feilet"-varsler når et forsøk
    // til slutt lykkes (manuell resend ELLER auto-retry).
    dismissInviteFailureAlerts(input.invitationId).catch((err) =>
      logger.warn(TAG, "dismiss invite-fail alerts feilet", { error: String(err) }),
    );
  }

  return { status, error, attemptedAt, messageId };
}
