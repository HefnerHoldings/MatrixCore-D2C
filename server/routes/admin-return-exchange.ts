// Task #2007 (RR-5) — Admin-endepunkt for å opprette bytte-ordre fra
// en retur-sak. UI-en i Returbehandling/ReturInspeksjon kaller denne
// når agent vil generere placeholder-draft-ordre for en `bytt`-retur.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logAudit } from "../audit";
import { createExchangeOrder } from "../services/return-exchange-service";
import { logger } from "../logger";

const TAG = "AdminReturnExchange";

const bodySchema = z.object({
  variantId: z.string().min(1).nullable().optional(),
  unitPriceExVatOre: z.number().int().nonnegative().nullable().optional(),
  productName: z.string().min(1).max(200).nullable().optional(),
});

export function registerAdminReturnExchangeRoutes(app: Express): void {
  app.post(
    "/api/admin/withdrawals/:id/exchange-order",
    requireAdmin,
    async (req: Request, res: Response) => {
      const parsed = bodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
      }
      try {
        const result = await createExchangeOrder({
          withdrawalId: req.params.id,
          variantId: parsed.data.variantId ?? null,
          unitPriceExVatOre: parsed.data.unitPriceExVatOre ?? null,
          productName: parsed.data.productName ?? null,
          adminUserId: req.session?.userId ?? null,
        });
        await logAudit(req, "withdrawal.exchange_order_created", "withdrawal_request", req.params.id, {
          offerId: result.offerId,
          variantId: result.variantId,
          totalIncVatOre: result.totalIncVatOre,
        });
        return res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "exchange-order failed", { id: req.params.id, err: msg });
        const status = msg === "withdrawal_not_found" || msg === "order_not_found" ? 404 : 500;
        return res.status(status).json({ error: msg });
      }
    },
  );
}
