// Task #2441 (Kategori D) — Offentlig portal for B2B-tilbud.
//
// Kunden mottar e-post med en `publicToken`-link. Portalen gir lese-
// tilgang til tilbudet og en "Aksepter"-knapp som markerer
// b2b_quotes.status='accepted' OG kjører convertQuoteToOrder hvis det
// finnes business_account_id og auto-conversion er ønsket.
//
// Routes mountes på `/portal/quotes/:token` (server-rendered HTML, ingen
// admin-auth) og `POST /portal/quotes/:token/accept` (JSON).

import type { Express } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { b2bQuotes, b2bQuoteLines, businessAccounts } from "@shared/schema";
import { renderQuoteHtml } from "../services/b2b/quote-pdf";
import { convertQuoteToOrder } from "../services/b2b/quote-conversion";
import { writeRfqAudit } from "../services/b2b/rfq-audit";
import { logger } from "../logger";

const TAG = "PortalQuotes";

export function registerPublicQuotePortalRoutes(app: Express) {
  app.get("/portal/quotes/:token", async (req, res) => {
    try {
      const [quote] = await db.select().from(b2bQuotes)
        .where(eq(b2bQuotes.publicToken, req.params.token)).limit(1);
      if (!quote) {
        res.status(404).type("html").send("<h1>Tilbudet finnes ikke</h1>");
        return;
      }
      const lines = await db.select().from(b2bQuoteLines)
        .where(eq(b2bQuoteLines.quoteId, quote.id)).orderBy(b2bQuoteLines.position);
      let acct: { name: string; orgNumber: string | null } | null = null;
      if (quote.businessAccountId) {
        const [a] = await db.select().from(businessAccounts).where(eq(businessAccounts.id, quote.businessAccountId)).limit(1);
        if (a) acct = { name: a.name, orgNumber: a.orgNumber };
      }

      // Markér som sett (én gang).
      if (!quote.viewedAt) {
        await db.update(b2bQuotes).set({ viewedAt: new Date(), updatedAt: new Date() })
          .where(eq(b2bQuotes.id, quote.id));
      }

      const html = renderQuoteHtml({
        quote,
        lines,
        businessAccount: acct,
        publicPortalUrl: null,
      });
      const acceptForm = quote.status === "converted" || quote.status === "rejected"
        ? `<p style="margin-top:24px;color:#666;text-align:center;">Tilbud er ${quote.status === "converted" ? "konvertert til ordre" : "avvist"}.</p>`
        : `<form method="POST" action="/portal/quotes/${quote.publicToken}/accept" style="margin-top:32px;text-align:center;">
            <button type="submit" style="padding:12px 32px;background:#0a7a3d;color:#fff;border:none;border-radius:4px;font-size:16px;cursor:pointer;">Aksepter tilbud</button>
          </form>`;
      // Append accept-form before </body>
      res.type("html").send(html.replace("</body>", `${acceptForm}</body>`));
    } catch (err) {
      logger.error(TAG, "Portal-render feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).type("html").send("<h1>Det oppstod en feil</h1>");
    }
  });

  app.post("/portal/quotes/:token/accept", async (req, res) => {
    try {
      const [quote] = await db.select().from(b2bQuotes)
        .where(eq(b2bQuotes.publicToken, req.params.token)).limit(1);
      if (!quote) {
        res.status(404).json({ error: "Tilbudet finnes ikke" });
        return;
      }
      if (quote.status === "converted") {
        res.json({ ok: true, alreadyConverted: true, orderId: quote.convertedOrderId });
        return;
      }
      if (!["sent", "viewed"].includes(quote.status)) {
        res.status(400).json({ error: `Kan ikke akseptere fra status '${quote.status}'` });
        return;
      }

      await db.update(b2bQuotes).set({
        status: "accepted",
        acceptedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(b2bQuotes.id, quote.id));

      await writeRfqAudit({
        tenantId: quote.tenantId,
        quoteId: quote.id,
        action: "quote.accepted",
        details: { via: "public_portal" },
      });

      let orderResult: { orderId: string; orderValueOre: number; currency: string } | null = null;
      if (quote.businessAccountId) {
        try {
          orderResult = await convertQuoteToOrder({
            quoteId: quote.id,
            tenantId: quote.tenantId,
            actorCustomerId: quote.customerId ?? null,
          });
        } catch (err) {
          logger.warn(TAG, "Auto-konvertering til ordre feilet", { err: err instanceof Error ? err.message : String(err), quoteId: quote.id });
        }
      }

      // Hvis nettleser-form, redirect tilbake; ellers JSON.
      if (req.headers.accept?.includes("text/html")) {
        res.redirect(`/portal/quotes/${req.params.token}`);
        return;
      }
      res.json({ ok: true, orderId: orderResult?.orderId ?? null });
    } catch (err) {
      logger.error(TAG, "Accept feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });
}
