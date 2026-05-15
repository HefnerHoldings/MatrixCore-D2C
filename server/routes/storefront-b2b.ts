// Task #2441 (Kategori D) — Storefront B2B-endepunkter.
//
// Minimum levedyktig: en kunde med business_account_id kan
// 1) be om pris-preview (kreditt-status + approval-terskel-evaluering)
// 2) sende inn cart for godkjenning eller direkte ordre
// 3) sende inn RFQ
//
// Ingen full SPA-storefront — `/b2b` server-renderes som en enkel side
// med RFQ-skjema. Logget-inn B2B-bruker autentiseres via egen mekanisme;
// for MVP-1 aksepterer vi (businessAccountId, customerId)-par i body
// og lar en seinere task hente dem fra session.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businessAccounts, businessUsers, organizations } from "@shared/schema";
import { enforceB2bGates } from "../services/b2b/checkout-hooks";
import { createRfq } from "../services/b2b/rfq";
import { logger } from "../logger";

const TAG = "StorefrontB2B";

const cartLineSchema = z.object({
  productId: z.string().optional().nullable(),
  variantId: z.string().optional().nullable(),
  description: z.string().min(1),
  sku: z.string().optional().nullable(),
  quantity: z.number().int().positive(),
  unitPriceOre: z.number().int().nonnegative(),
  vatRate: z.number().int().min(0).max(100).optional(),
});

const previewSchema = z.object({
  businessAccountId: z.string().min(1),
  amountOre: z.number().int().nonnegative(),
});

const submitSchema = z.object({
  businessAccountId: z.string().min(1),
  cart: z.array(cartLineSchema).min(1),
  purchaseOrderRef: z.string().optional().nullable(),
});

function sessionCustomerId(req: Request): string | null {
  return (req.session as { customerId?: string } | undefined)?.customerId ?? null;
}

const rfqSchema = z.object({
  businessAccountId: z.string().optional().nullable(),
  contactName: z.string().min(1),
  contactEmail: z.string().email(),
  contactPhone: z.string().optional().nullable(),
  message: z.string().optional().nullable(),
  currency: z.string().length(3).optional(),
  lines: z.array(z.object({
    productId: z.string().optional().nullable(),
    description: z.string().min(1),
    sku: z.string().optional().nullable(),
    quantity: z.number().int().positive(),
    targetUnitPriceOre: z.number().int().nonnegative().optional().nullable(),
    notes: z.string().optional().nullable(),
  })).min(1),
});

async function tenantForBusinessAccount(businessAccountId: string): Promise<string | null> {
  const [a] = await db.select({ tenantId: businessAccounts.tenantId })
    .from(businessAccounts).where(eq(businessAccounts.id, businessAccountId)).limit(1);
  return a?.tenantId ?? null;
}

async function memberBelongsToAccount(customerId: string, businessAccountId: string): Promise<boolean> {
  const rows = await db.select({ id: businessUsers.id }).from(businessUsers)
    .where(and(
      eq(businessUsers.businessAccountId, businessAccountId),
      eq(businessUsers.customerId, customerId),
    ))
    .limit(1);
  return rows.length > 0;
}

export function registerStorefrontB2BRoutes(app: Express) {
  // -- Cart-preview: returnerer kreditt-status + om godkjenning kreves.
  app.post("/api/storefront/b2b/preview", async (req: Request, res: Response) => {
    try {
      const parsed = previewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() });
        return;
      }
      const customerId = sessionCustomerId(req);
      if (!customerId) { res.status(401).json({ error: "Krever innlogget B2B-kunde" }); return; }
      const tenantId = await tenantForBusinessAccount(parsed.data.businessAccountId);
      if (!tenantId) { res.status(404).json({ error: "Bedriftskonto ikke funnet" }); return; }
      if (!(await memberBelongsToAccount(customerId, parsed.data.businessAccountId))) {
        res.status(403).json({ error: "Kunden er ikke knyttet til bedriftskontoen" }); return;
      }
      const decision = await enforceB2bGates({
        tenantId,
        businessAccountId: parsed.data.businessAccountId,
        requestingCustomerId: customerId,
        amountOre: parsed.data.amountOre,
        cartSnapshot: { preview: true },
      });
      // Preview skal ikke faktisk opprette approval — slett raden hvis vi laget en.
      if (decision.decision === "requires_approval") {
        const { purchaseApprovals } = await import("@shared/schema");
        await db.delete(purchaseApprovals).where(eq(purchaseApprovals.id, decision.approvalId));
      }
      res.json({ decision: decision.decision, reason: "reason" in decision ? decision.reason : null });
    } catch (err) {
      logger.error(TAG, "Preview feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -- Submit: kjør gates på ekte cart og opprett approval/ordre.
  app.post("/api/storefront/b2b/submit", async (req: Request, res: Response) => {
    try {
      const parsed = submitSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
      const customerId = sessionCustomerId(req);
      if (!customerId) { res.status(401).json({ error: "Krever innlogget B2B-kunde" }); return; }
      const tenantId = await tenantForBusinessAccount(parsed.data.businessAccountId);
      if (!tenantId) { res.status(404).json({ error: "Bedriftskonto ikke funnet" }); return; }
      if (!(await memberBelongsToAccount(customerId, parsed.data.businessAccountId))) {
        res.status(403).json({ error: "Kunden er ikke knyttet til bedriftskontoen" }); return;
      }

      const totalOre = parsed.data.cart.reduce((s, l) => {
        const gross = l.unitPriceOre * l.quantity;
        const vat = Math.round((gross * (l.vatRate ?? 25)) / 100);
        return s + gross + vat;
      }, 0);

      const decision = await enforceB2bGates({
        tenantId,
        businessAccountId: parsed.data.businessAccountId,
        requestingCustomerId: customerId,
        amountOre: totalOre,
        cartSnapshot: { lines: parsed.data.cart, totalOre },
        purchaseOrderRef: parsed.data.purchaseOrderRef ?? null,
      });
      res.json({ ...decision, totalOre });
    } catch (err) {
      logger.error(TAG, "Submit feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -- RFQ submit fra storefront.
  app.post("/api/storefront/b2b/rfq", async (req: Request, res: Response) => {
    try {
      const parsed = rfqSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig body", details: parsed.error.flatten() }); return; }
      // Tenant-resolusjon: 1) eksplisitt businessAccountId, 2) front-context
      // (front → organization → tenant). Ingen fallback til "første tenant" —
      // hvis vi ikke kan resolve, avvis (multi-tenant-sikkerhet).
      let tenantId: string | null = null;
      if (parsed.data.businessAccountId) {
        tenantId = await tenantForBusinessAccount(parsed.data.businessAccountId);
        if (!tenantId) { res.status(404).json({ error: "Bedriftskonto ikke funnet" }); return; }
      } else {
        const orgId = req.front?.front?.organizationId ?? null;
        if (orgId) {
          const [org] = await db.select({ tenantId: organizations.tenantId })
            .from(organizations).where(eq(organizations.id, orgId)).limit(1);
          tenantId = org?.tenantId ?? null;
        }
      }
      if (!tenantId) {
        res.status(400).json({ error: "Kan ikke avgjøre tenant for forespørselen" });
        return;
      }
      const result = await createRfq({
        tenantId,
        businessAccountId: parsed.data.businessAccountId ?? null,
        contactName: parsed.data.contactName,
        contactEmail: parsed.data.contactEmail,
        contactPhone: parsed.data.contactPhone ?? null,
        currency: parsed.data.currency,
        message: parsed.data.message ?? null,
        lines: parsed.data.lines,
        source: "storefront",
      });
      res.json({ ok: true, rfqId: result.rfq.id, rfqNumber: result.rfq.rfqNumber });
    } catch (err) {
      logger.error(TAG, "RFQ feilet", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Internal error" });
    }
  });

  // -- Server-rendered /b2b portal-side (ingen SPA).
  app.get("/b2b", (_req: Request, res: Response) => {
    res.type("html").send(`<!doctype html>
<html lang="nb"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>B2B — Be om tilbud</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; color:#111; }
  h1 { font-size: 28px; margin-bottom: 8px; }
  p.lead { color:#555; margin-bottom: 32px; }
  label { display:block; margin-top: 16px; font-weight: 600; font-size: 14px; }
  input, textarea, select { width:100%; padding:10px; border:1px solid #ddd; border-radius:4px; margin-top:4px; box-sizing:border-box; font-size:14px; }
  .lines { margin-top: 24px; }
  .line { display:grid; grid-template-columns: 3fr 1fr 1fr auto; gap:8px; align-items:end; margin-bottom:8px; }
  .line label { margin:0; font-weight:400; font-size:12px; color:#666; }
  button { padding:12px 24px; background:#0a7a3d; color:#fff; border:none; border-radius:4px; font-size:16px; cursor:pointer; margin-top:24px; }
  button.secondary { background:#666; }
  .ok { background:#e8f5e9; color:#1b5e20; padding:12px; border-radius:4px; margin-top:16px; }
  .err { background:#ffebee; color:#b71c1c; padding:12px; border-radius:4px; margin-top:16px; }
</style>
</head><body>
  <h1>Be om tilbud (B2B)</h1>
  <p class="lead">Send oss en forespørsel, så kommer en av våre rådgivere tilbake innen 1 virkedag.</p>
  <form id="rfq-form">
    <label>Navn *<input name="contactName" required></label>
    <label>E-post *<input name="contactEmail" type="email" required></label>
    <label>Telefon<input name="contactPhone"></label>
    <label>Org.nr / firmanavn (valgfritt)<input name="businessAccountId" placeholder="Bruk eksisterende konto-ID hvis du har en"></label>
    <label>Valuta<select name="currency"><option>NOK</option><option>EUR</option><option>USD</option><option>SEK</option><option>DKK</option></select></label>
    <div class="lines">
      <strong>Linjer</strong>
      <div class="line"><div><label>Beskrivelse</label><input name="d0" required></div><div><label>Antall</label><input name="q0" type="number" value="1" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t0" type="number" min="0" step="0.01"></div><div></div></div>
      <div class="line"><div><label>Beskrivelse</label><input name="d1"></div><div><label>Antall</label><input name="q1" type="number" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t1" type="number" min="0" step="0.01"></div><div></div></div>
      <div class="line"><div><label>Beskrivelse</label><input name="d2"></div><div><label>Antall</label><input name="q2" type="number" min="1"></div><div><label>Mål-pris (kr/stk)</label><input name="t2" type="number" min="0" step="0.01"></div><div></div></div>
    </div>
    <label>Melding<textarea name="message" rows="4"></textarea></label>
    <button type="submit" data-testid="button-rfq-submit">Send forespørsel</button>
    <div id="result"></div>
  </form>
  <script>
    document.getElementById('rfq-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = [];
      for (let i=0;i<3;i++) {
        const d = f['d'+i].value.trim();
        const q = parseInt(f['q'+i].value || '0', 10);
        if (!d || q <= 0) continue;
        const t = parseFloat(f['t'+i].value || '0');
        lines.push({ description: d, quantity: q, targetUnitPriceOre: t > 0 ? Math.round(t*100) : null });
      }
      const body = {
        contactName: f.contactName.value, contactEmail: f.contactEmail.value,
        contactPhone: f.contactPhone.value || null,
        businessAccountId: f.businessAccountId.value || null,
        currency: f.currency.value, message: f.message.value || null,
        lines,
      };
      const result = document.getElementById('result');
      result.className=''; result.textContent='Sender...';
      try {
        const r = await fetch('/api/storefront/b2b/rfq', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) });
        const j = await r.json();
        if (r.ok) { result.className='ok'; result.textContent='Takk! Forespørsel '+j.rfqNumber+' er mottatt.'; }
        else { result.className='err'; result.textContent='Feil: ' + (j.error || r.statusText); }
      } catch (err) { result.className='err'; result.textContent='Feil: ' + err.message; }
    });
  </script>
</body></html>`);
  });
}
