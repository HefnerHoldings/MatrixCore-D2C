// Task #2404 — Sanntid-varsler når en kampanje blir duplisert eller pauset.
//
// Andre admin-økter som har samme kampanje åpen får en proaktiv-alert
// (vises som orb-puls + toast i KampanjeHub via /api/notifications/stream).
// Vi sender ALDRI varsel tilbake til den admin-en som utførte handlingen.
//
// Best-effort: feiler aldri request-flyten hvis varsling feiler.

import type { Request } from "express";
import { sql, and, eq, or, isNull, ne } from "drizzle-orm";
import { db } from "../db";
import { users } from "@shared/schema/core";
import { logger } from "../logger";

const TAG = "AdCampaignCollabAlerts";

type CampaignCollabKind = "duplicated" | "paused";

interface NotifyInput {
  req: Request;
  kind: CampaignCollabKind;
  campaignId: string;
  campaignName: string;
  frontId: string | null;
  /** Kun satt ved duplisering — gir alert-en et lenke-mål til kopien. */
  duplicateCampaignId?: string | null;
}

async function loadOtherAdminUserIds(
  actorUserId: string | null,
  frontId: string | null,
): Promise<string[]> {
  try {
    const roleFilter = sql`${users.role} IN ('admin','superadmin','platform_super_admin','tenant_owner')`;
    const conds = [eq(users.active, true), roleFilter];
    if (frontId) {
      conds.push(or(isNull(users.frontId), eq(users.frontId, frontId))!);
    }
    if (actorUserId) conds.push(ne(users.id, actorUserId));
    const rows = await db.select({ id: users.id }).from(users).where(and(...conds));
    return rows.map((r) => r.id);
  } catch (err) {
    logger.warn(TAG, "load admin users failed", { err: String(err) });
    return [];
  }
}

async function resolveActorName(actorUserId: string | null): Promise<string> {
  if (!actorUserId) return "en annen admin";
  try {
    const [row] = await db
      .select({ displayName: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);
    return row?.displayName || row?.email || "en annen admin";
  } catch {
    return "en annen admin";
  }
}

export async function notifyOtherAdminsOfCampaignEvent(input: NotifyInput): Promise<void> {
  try {
    const actorUserId = (input.req.session as any)?.userId ?? null;
    const [adminIds, actorName] = await Promise.all([
      loadOtherAdminUserIds(actorUserId, input.frontId),
      resolveActorName(actorUserId),
    ]);
    if (adminIds.length === 0) return;

    const { pushProactiveAlert } = await import("../routes/core-orb");
    const isPause = input.kind === "paused";
    const eventType = isPause ? "ad_campaign.paused" : "ad_campaign.duplicated";
    const title = isPause
      ? `Kampanje pauset: ${input.campaignName}`
      : `Kampanje duplisert: ${input.campaignName}`;
    const body = isPause
      ? `${actorName} pauset kampanjen «${input.campaignName}».`
      : `${actorName} dupliserte kampanjen «${input.campaignName}».`;
    const navigatePath = isPause
      ? `/admin/markedsforing/kampanjer/${input.campaignId}`
      : input.duplicateCampaignId
        ? `/admin/markedsforing/kampanjer/${input.duplicateCampaignId}`
        : `/admin/markedsforing/kampanjer/${input.campaignId}`;

    await Promise.all(
      adminIds.map((userId) =>
        pushProactiveAlert({
          userId,
          eventType,
          title,
          body,
          severity: "info",
          priority: 3,
          entityType: "ad_campaign",
          entityId: input.campaignId,
          navigatePath,
          payload: {
            campaignId: input.campaignId,
            campaignName: input.campaignName,
            duplicateCampaignId: input.duplicateCampaignId ?? null,
            actorUserId,
            actorName,
            kind: input.kind,
          },
        }).catch((err) =>
          logger.warn(TAG, "pushProactiveAlert failed", { userId, err: String(err) }),
        ),
      ),
    );
  } catch (err) {
    logger.warn(TAG, "notify failed", { err: String(err) });
  }
}
