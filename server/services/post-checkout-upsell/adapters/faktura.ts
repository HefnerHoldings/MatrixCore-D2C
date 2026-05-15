// Task #2301 — Faktura-oppsalg-adapter.
//
// Mekanikk: Hold den åpne fakturaen åpen i `issuanceDelayMinutes` minutter
// etter første kjøp. Hvert oppsalg-aksept legger en linje på fakturaen og
// flytter `scheduledIssueAt` framover hvis vi har plass innenfor maks-
// vindu. Når vinduet stenger eller kunden lukker oppsalg-tunnelen,
// utstedes fakturaen som vanlig.

import { sql } from "drizzle-orm";
import { db } from "../../../db";
import { logger } from "../../../logger";
import type {
  PostCheckoutUpsellAdapter,
  UpsellChargeContext,
  UpsellChargeOutcome,
} from "../adapter";
import { rowsOf } from "../db-utils";

const TAG = "FakturaUpsellAdapter";

interface FakturaState {
  invoiceId?: string;
  issuanceDelayMinutes?: number;
  scheduledIssueAt?: string;
  appendedLineIds?: string[];
}

export const fakturaUpsellAdapter: PostCheckoutUpsellAdapter = {
  name: "faktura",

  canExtendOrder() {
    // Faktura-flyten er den mest fleksible: vi kan stable så mange linjer
    // vi vil så lenge fakturaen ikke er utstedt.
    return true;
  },

  async chargeUpsell(ctx: UpsellChargeContext): Promise<UpsellChargeOutcome> {
    const state = (ctx.pspState ?? {}) as FakturaState;
    const invoiceId = state.invoiceId;
    if (!invoiceId) {
      return {
        kind: "failed",
        failureReason: "missing_invoice",
      };
    }
    try {
      // Sjekk at fakturaen fortsatt er åpen (ikke utstedt).
      const statusResult = await db.execute<{ status: string | null }>(sql`
        SELECT status FROM invoices WHERE id = ${invoiceId} LIMIT 1
      `);
      const [row] = rowsOf<{ status: string | null }>(statusResult);
      if (!row) {
        return { kind: "failed", failureReason: "invoice_not_found" };
      }
      if (row.status && !["draft", "scheduled", "open"].includes(row.status)) {
        return { kind: "failed", failureReason: "invoice_already_issued" };
      }

      // Skriv en faktura-linje (best-effort — schema kan variere mellom
      // installasjoner; vi bruker raw SQL og ignorerer ikke-eksisterende
      // kolonner via INSERT-on-fail-skip).
      const lineId = crypto.randomUUID();
      try {
        await db.execute(sql`
          INSERT INTO invoice_lines
            (id, invoice_id, description, quantity, unit_price_ore, line_total_ore, created_at)
          VALUES
            (${lineId}, ${invoiceId},
             ${"Oppsalg: produkt " + ctx.offer.productId},
             1,
             ${ctx.offer.unitPriceMinor},
             ${ctx.offer.unitPriceMinor},
             NOW())
        `);
      } catch (err) {
        // Faktura-flyten er bare "charged" når linja faktisk er lagt til
        // fakturaen. Ellers risikerer vi å vise kunden et akseptert
        // oppsalg som aldri kommer på fakturaen.
        logger.error(TAG, "invoice_line_insert_failed", {
          error: err instanceof Error ? err.message : String(err),
          invoiceId,
          offerId: ctx.offer.id,
        });
        return {
          kind: "failed",
          failureReason: "invoice_line_insert_failed",
        };
      }

      const appendedLineIds = [...(state.appendedLineIds ?? []), lineId];
      const issuanceDelayMinutes = state.issuanceDelayMinutes ?? 10;
      const scheduledIssueAt = new Date(Date.now() + issuanceDelayMinutes * 60_000).toISOString();
      return {
        kind: "charged",
        paymentId: lineId,
        updatedState: {
          ...state,
          appendedLineIds,
          scheduledIssueAt,
        },
      };
    } catch (err) {
      logger.error(TAG, "chargeUpsell failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return { kind: "failed", failureReason: "internal_error" };
    }
  },

  async finalizeWindow(ctx) {
    const state = (ctx.pspState ?? {}) as FakturaState;
    if (!state.invoiceId) return;
    try {
      // Markér fakturaen klar til utstedelse. Den faktiske utstedelsen
      // gjøres av invoice-scheduler-jobben.
      await db.execute(sql`
        UPDATE invoices
        SET status = 'ready', updated_at = NOW()
        WHERE id = ${state.invoiceId} AND status IN ('draft', 'scheduled', 'open')
      `);
    } catch (err) {
      logger.warn(TAG, "finalizeWindow could not mark invoice ready", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
};
