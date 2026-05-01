// Task #481 — Audit-helper for connector-event-logging.

import { db } from "../../db";
import { connectorAuditLog } from "@shared/schema/connectors";
import { logger } from "../../logger";

const TAG = "ConnectorAudit";

export type AuditAction =
  | "installed"
  | "updated"
  | "uninstalled"
  | "tested"
  | "secret_set"
  | "secret_rotated"
  | "secret_deleted"
  | "mapping_created"
  | "mapping_updated"
  | "mapping_deleted"
  | "webhook_received"
  | "webhook_replayed"
  | "webhook_dead_lettered"
  | "secrets_migrated";

export async function recordAudit(args: {
  connectorId: string | null;
  action: AuditAction;
  actorUserId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(connectorAuditLog).values({
      connectorId: args.connectorId,
      action: args.action,
      actorUserId: args.actorUserId ?? null,
      details: args.details ?? {},
    });
  } catch (err: unknown) {
    // Audit-feil skal aldri velte hovedflyten.
    logger.warn(TAG, "audit insert failed", { action: args.action, error: String(err) });
  }
}
