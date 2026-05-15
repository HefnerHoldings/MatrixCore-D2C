// Task #2390 — Lager-varsler via Orb / proaktive varsler.
//
// Kalles fra `inventory-service.decrementStockForOrder` etter at
// dekrementet er kommittet og vi har oppdaget enten oversell (lager
// klampet til 0) eller belowThreshold (lager <= low_stock_threshold).
//
// Tenant-isolasjon (kritisk): Caller MÅ sende inn `tenantId` og
// `frontId` fra ordren — vi gjør ALDRI en SKU-lookup for å avlede
// tenant (SKU er ikke globalt unik i schema, så det ville kunne
// dispatche varsler til feil tenant). Admin-brukere som har en
// `frontId` får KUN varsler for sin egen front; admins uten frontId
// (superadmin / global) får alle varsler.
//
// Tre kanaler:
//   1) Proactive-alert pr. admin-bruker scopet til samme front (vises
//      i Lexi/orb-feeden via /api/notifications/stream +
//      /api/core/proactive-alerts).
//   2) BaaS realtime-bus + webhook-dispatch via dispatchWebhookEvent
//      til den oppgitte tenantId — tenant-A's webhooks får aldri
//      tenant-B's events.
//
// Best-effort: feiler aldri ordreflyten hvis varsling feiler.

import { sql, and, eq, or, isNull } from "drizzle-orm";
import { db } from "../db";
import { users } from "@shared/schema/core";
import { logger } from "../logger";

const TAG = "InventoryAlerts";

export interface InventoryAlertInput {
  orderId: string;
  /** Tenant som EIER ordren — MÅ leveres fra orders.tenant_id */
  tenantId: string | null;
  /** Front som ordren ble lagt på — brukes til å scope admin-varsler */
  frontId: string | null;
  sku: string;
  productInventoryId: string;
  /** Valgfritt: produkt-navn til visning (resolvert av caller for å
   *  unngå usikker SKU-lookup på tvers av tenants). */
  productName?: string | null;
  newStock: number;
  threshold: number;
  oversell: boolean;
  belowThreshold: boolean;
}

async function loadAdminUserIdsForFront(frontId: string | null): Promise<string[]> {
  try {
    // Admin-brukere uten frontId er globale (superadmin/tenant_owner).
    // De får varsler for ALLE fronter. Front-bundne admins får KUN
    // varsler for sin egen front.
    const cond = frontId
      ? and(
          eq(users.active, true),
          sql`${users.role} IN ('admin','superadmin','platform_super_admin','tenant_owner')`,
          or(isNull(users.frontId), eq(users.frontId, frontId)),
        )
      : and(
          eq(users.active, true),
          sql`${users.role} IN ('superadmin','platform_super_admin','tenant_owner')`,
          isNull(users.frontId),
        );
    const rows = await db.select({ id: users.id }).from(users).where(cond);
    return rows.map((r) => r.id);
  } catch (err) {
    logger.warn(TAG, "load admin users failed", { err: String(err) });
    return [];
  }
}

export async function emitInventoryAlert(input: InventoryAlertInput): Promise<void> {
  if (!input.oversell && !input.belowThreshold) return;
  const isOut = input.oversell || input.newStock === 0;
  const eventType = isOut ? "inventory.out" : "inventory.low";
  const productName = input.productName ?? input.sku;
  const title = isOut
    ? `Tomt på lager: ${productName}`
    : `Lavt lager: ${productName}`;
  const body = isOut
    ? `SKU ${input.sku} er nede i 0 på lager etter ordre ${input.orderId.slice(0, 8)}.`
    : `SKU ${input.sku} har ${input.newStock} igjen (terskel ${input.threshold}).`;

  // 1) Proactive alerts pr. admin scopet til ordrens front.
  try {
    const { pushProactiveAlert } = await import("../routes/core-orb");
    const adminIds = await loadAdminUserIdsForFront(input.frontId);
    for (const userId of adminIds) {
      try {
        await pushProactiveAlert({
          userId,
          eventType,
          title,
          body,
          severity: isOut ? "error" : "warning",
          priority: isOut ? 1 : 2,
          entityType: "product_inventory",
          entityId: input.productInventoryId,
          navigatePath: "/admin/nettbutikk/lager",
          payload: {
            sku: input.sku,
            newStock: input.newStock,
            threshold: input.threshold,
            orderId: input.orderId,
            frontId: input.frontId,
          },
        });
      } catch (err) {
        logger.warn(TAG, "pushProactiveAlert failed", { userId, err: String(err) });
      }
    }
  } catch (err) {
    logger.warn(TAG, "proactive-alerts module load failed", { err: String(err) });
  }

  // 2) Realtime + webhook-dispatch til ordrens tenant. Uten tenantId
  //    skipper vi BaaS-dispatch — vi gjetter ALDRI tenant fra SKU.
  if (input.tenantId) {
    try {
      const { dispatchWebhookEvent } = await import("./webhook-dispatcher");
      await dispatchWebhookEvent({
        tenantId: input.tenantId,
        eventType,
        data: {
          sku: input.sku,
          product_name: productName,
          new_stock: input.newStock,
          threshold: input.threshold,
          order_id: input.orderId,
          front_id: input.frontId,
          oversell: input.oversell,
        },
      });
    } catch (err) {
      logger.warn(TAG, "dispatchWebhookEvent failed", { err: String(err) });
    }
  }
}
