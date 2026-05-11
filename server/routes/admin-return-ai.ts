// Task #2007 (RR-5) — AI-utkast for retur-svar. Bruker prompt-templaten
// `return_reply_draft` og henter relevant kontekst (kundens retur,
// årsakskode, ordre-historikk, abonnement-streak) før kallet.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { withdrawalRequests, orders, customers } from "@shared/schema";
import { requireAdmin } from "../auth";
import { runTemplate } from "../services/ai-prompts-store";
import { logger } from "../logger";

const TAG = "AdminReturnAi";

export function registerAdminReturnAiRoutes(app: Express): void {
  app.post(
    "/api/admin/withdrawals/:id/ai-draft",
    requireAdmin,
    async (req: Request, res: Response) => {
      const [w] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!w) return res.status(404).json({ error: "not_found" });
      const [order] = await db.select().from(orders).where(eq(orders.id, w.orderId)).limit(1);
      const customerRow = w.customerId
        ? (await db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1))[0]
        : undefined;

      const customerName =
        [customerRow?.firstName, customerRow?.lastName].filter(Boolean).join(" ").trim() ||
        [order?.firstName, order?.lastName].filter(Boolean).join(" ").trim() ||
        "Kunde";
      const variables = {
        customerName,
        requestType: w.requestType ?? "angrerett",
        reasonCode: w.customerReasonCode ?? "annet",
        reasonText: w.customerReasonText ?? "",
        proposedRefundKr: ((w.proposedRefundAmount ?? 0) / 100).toFixed(2),
        status: w.status,
        orderId: w.orderId,
      };
      try {
        const result = await runTemplate({
          key: "return_reply_draft",
          variables,
          frontId: w.frontId,
          expectJson: false,
        });
        return res.json({
          draft: result.text,
          model: result.template.model,
          costOre: result.costOre,
          latencyMs: result.latencyMs,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "ai-draft failed", { id: req.params.id, err: msg });
        return res.status(500).json({ error: "ai_draft_failed", message: msg });
      }
    },
  );
}
