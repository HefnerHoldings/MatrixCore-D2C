// Task #2328 — Publikum-API for POS-PWA-en. I motsetning til
// `/api/admin/pos/*` (som krever admin-session-cookie) er disse endepunktene
// autentisert med terminal-`authToken` som Bearer i `Authorization`-headeren.
// Det lar PWA-en kjøre på en delt tablet uten admin-innlogging — kun
// pairing-token + PIN.
//
// Endepunkter:
//   GET  /api/pos/public/me                 — terminal-info + åpent skift
//   POST /api/pos/public/pin/verify         — låser opp PWA-en
//   POST /api/pos/public/shifts/open        — åpne nytt skift
//   POST /api/pos/public/shifts/:id/close   — lukk skift (kontant-avstemming)
//   POST /api/pos/public/transactions       — registrer salg (idempotent på client_uuid)
//   POST /api/pos/public/receipt            — send kvittering på e-post/SMS
//   POST /api/pos/public/stripe/connection-token — Stripe Terminal SDK init
//   POST /api/pos/public/vipps/charge       — Vipps i butikk (QR/MobilePay-lignende)

import type { Express, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import { and, eq, desc, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import {
  posTerminals,
  posShifts,
  posTransactions,
  productInventory,
  products,
  POS_PAYMENT_METHODS,
  type PosTerminal,
} from "@shared/schema";
import { logger } from "../logger";

const TAG = "PosPublic";

interface PosPublicRequest extends Request {
  posTerminal?: PosTerminal;
}

async function requireTerminalAuth(req: PosPublicRequest, res: Response, next: NextFunction) {
  const auth = req.headers.authorization || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return res.status(401).json({ error: "Mangler Bearer-token" });
  const token = m[1].trim();
  if (!token) return res.status(401).json({ error: "Tomt token" });
  const [terminal] = await db.select().from(posTerminals)
    .where(eq(posTerminals.authToken, token)).limit(1);
  if (!terminal) return res.status(401).json({ error: "Ugyldig terminal-token" });
  if (terminal.status === "disabled") return res.status(403).json({ error: "Terminal er deaktivert" });
  // Touch lastSeenAt — best effort, ignorer feil.
  db.update(posTerminals).set({ lastSeenAt: new Date() })
    .where(eq(posTerminals.id, terminal.id))
    .catch((err) => logger.warn(TAG, "lastSeenAt update failed", { error: String(err) }));
  req.posTerminal = terminal;
  next();
}

function hashPin(pin: string, salt: string): string {
  return crypto.createHash("sha256").update(`${pin}:${salt}`).digest("hex");
}

async function getMe(req: PosPublicRequest, res: Response) {
  const t = req.posTerminal!;
  const [openShift] = await db.select().from(posShifts)
    .where(and(eq(posShifts.terminalId, t.id), isNull(posShifts.closedAt)))
    .orderBy(desc(posShifts.openedAt))
    .limit(1);
  res.json({
    terminal: {
      id: t.id, name: t.name, location: t.location, kind: t.kind,
      tenantId: t.tenantId, frontId: t.frontId, settings: t.settings,
    },
    openShift: openShift ?? null,
  });
}

async function verifyPin(req: PosPublicRequest, res: Response) {
  try {
    const { pin } = z.object({ pin: z.string().min(1) }).parse(req.body);
    const t = req.posTerminal!;
    if (!t.pinHash || !t.pinSalt) return res.status(409).json({ error: "Ingen PIN satt på terminalen" });
    const ok = hashPin(pin, t.pinSalt) === t.pinHash;
    if (!ok) return res.status(401).json({ error: "Feil PIN" });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function openShiftPublic(req: PosPublicRequest, res: Response) {
  try {
    const { openingCashOre } = z.object({
      openingCashOre: z.number().int().nonnegative().default(0),
    }).parse(req.body);
    const t = req.posTerminal!;
    const [existing] = await db.select().from(posShifts)
      .where(and(eq(posShifts.terminalId, t.id), isNull(posShifts.closedAt))).limit(1);
    if (existing) return res.status(409).json({ error: "Skiftet er allerede åpent", shiftId: existing.id });
    const [row] = await db.insert(posShifts).values({
      terminalId: t.id,
      openedByUserId: `pos:${t.id}`,
      openingCashOre,
    }).returning();
    res.json({ shift: row });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function closeShiftPublic(req: PosPublicRequest, res: Response) {
  try {
    const { closingCashOre, notes } = z.object({
      closingCashOre: z.number().int().nonnegative(),
      notes: z.string().optional(),
    }).parse(req.body);
    const t = req.posTerminal!;
    const [shift] = await db.select().from(posShifts).where(eq(posShifts.id, req.params.id)).limit(1);
    if (!shift) return res.status(404).json({ error: "Skift ikke funnet" });
    if (shift.terminalId !== t.id) return res.status(403).json({ error: "Skift tilhører annen terminal" });
    if (shift.closedAt) return res.status(409).json({ error: "Skiftet er allerede lukket" });
    const [agg] = await db.select({
      sales: sql<number>`COALESCE(SUM(CASE WHEN payment_method = 'cash' AND amount_ore > 0 THEN amount_ore ELSE 0 END), 0)::int`,
      refunds: sql<number>`COALESCE(SUM(CASE WHEN payment_method = 'cash' AND amount_ore < 0 THEN amount_ore ELSE 0 END), 0)::int`,
      totalSales: sql<number>`COALESCE(SUM(CASE WHEN amount_ore > 0 THEN amount_ore ELSE 0 END), 0)::int`,
      totalRefunds: sql<number>`COALESCE(SUM(CASE WHEN amount_ore < 0 THEN amount_ore ELSE 0 END), 0)::int`,
      txCount: sql<number>`COUNT(*)::int`,
    }).from(posTransactions).where(eq(posTransactions.shiftId, shift.id));
    const expectedCash = (shift.openingCashOre ?? 0) + (agg?.sales ?? 0) + (agg?.refunds ?? 0);
    await db.update(posShifts).set({
      closedAt: new Date(),
      closedByUserId: `pos:${t.id}`,
      closingCashOre,
      expectedCashOre: expectedCash,
      totalSalesOre: agg?.totalSales ?? 0,
      totalRefundsOre: Math.abs(agg?.totalRefunds ?? 0),
      transactionCount: agg?.txCount ?? 0,
      notes,
    }).where(eq(posShifts.id, shift.id));
    res.json({ ok: true, expectedCashOre: expectedCash, varianceOre: closingCashOre - expectedCash });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function recordTransactionPublic(req: PosPublicRequest, res: Response) {
  try {
    const schema = z.object({
      shiftId: z.string().min(1),
      paymentMethod: z.enum(POS_PAYMENT_METHODS as unknown as [string, ...string[]]),
      amountOre: z.number().int(),
      currency: z.string().default("NOK"),
      orderId: z.string().optional(),
      refundOfId: z.string().optional(),
      lines: z.array(z.record(z.unknown())).default([]),
      metadata: z.record(z.unknown()).optional(),
      // Idempotency-nøkkel fra PWA-en. Samme uuid → samme rad.
      clientUuid: z.string().min(8).max(64),
      // Task #2495 — Stripe Terminal-betalinger MÅ ledsages av en
      // PaymentIntent-id som serveren verifiserer mot Stripe før
      // transaksjonen registreres. Forhindrer at klient (kiosk eller
      // POS) markerer salg som betalt uten reell kort-godkjenning.
      stripePaymentIntentId: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const t = req.posTerminal!;
    const [shift] = await db.select().from(posShifts).where(eq(posShifts.id, parsed.shiftId)).limit(1);
    if (!shift) return res.status(404).json({ error: "Skift ikke funnet" });
    if (shift.terminalId !== t.id) return res.status(403).json({ error: "Skift tilhører annen terminal" });
    if (shift.closedAt) return res.status(409).json({ error: "Skiftet er lukket" });
    // Stripe Terminal: krev verifisert PaymentIntent som tilhører
    // denne terminalen (verifiseres via metadata satt ved opprettelse).
    if (parsed.paymentMethod === "stripe_terminal" && !parsed.refundOfId) {
      const verify = await verifyStripePaymentIntent(parsed.stripePaymentIntentId, parsed.amountOre, parsed.currency, t.id, t.tenantId);
      if (!verify.ok) return res.status(402).json({ error: verify.error });
      parsed.metadata = { ...(parsed.metadata ?? {}), stripe_payment_intent_id: verify.id, stripe_charge_id: verify.chargeId };
    }
    // Sjekk eksisterende rad først (for idempotent svar uten konflikt-feil).
    const [existing] = await db.select().from(posTransactions)
      .where(eq(posTransactions.clientUuid, parsed.clientUuid)).limit(1);
    if (existing) return res.json({ transaction: existing, deduped: true });
    try {
      const [row] = await db.insert(posTransactions).values({
        shiftId: shift.id,
        terminalId: shift.terminalId,
        orderId: parsed.orderId,
        refundOfId: parsed.refundOfId,
        paymentMethod: parsed.paymentMethod,
        amountOre: parsed.amountOre,
        currency: parsed.currency,
        lines: parsed.lines as unknown as Record<string, unknown>[],
        metadata: parsed.metadata as unknown as Record<string, unknown>,
        clientUuid: parsed.clientUuid,
      }).returning();
      res.json({ transaction: row, deduped: false });
    } catch (err) {
      // Race på unique-index → returner eksisterende rad.
      if (String(err).includes("unique") || String(err).includes("duplicate")) {
        const [r2] = await db.select().from(posTransactions)
          .where(eq(posTransactions.clientUuid, parsed.clientUuid)).limit(1);
        if (r2) return res.json({ transaction: r2, deduped: true });
      }
      throw err;
    }
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

interface ReceiptLine { sku?: string; name: string; priceOre: number; qty: number }

function formatReceiptText(args: {
  terminalName: string; location: string | null;
  txId: string; createdAt: Date; paymentMethod: string;
  lines: ReceiptLine[]; totalOre: number; currency: string;
}): string {
  const w = 32; // 32 char ESC/POS termisk
  const pad = (l: string, r: string) => {
    const space = Math.max(1, w - l.length - r.length);
    return l + " ".repeat(space) + r;
  };
  const fmt = (ore: number) => `${(ore / 100).toFixed(2)} ${args.currency}`;
  const out: string[] = [];
  out.push(args.terminalName.toUpperCase());
  if (args.location) out.push(args.location);
  out.push("-".repeat(w));
  out.push(args.createdAt.toLocaleString("nb-NO"));
  out.push(`Kvittering #${args.txId.slice(0, 8)}`);
  out.push("-".repeat(w));
  for (const l of args.lines) {
    out.push(`${l.qty} x ${l.name}`.slice(0, w));
    out.push(pad("", fmt(l.priceOre * l.qty)));
  }
  out.push("-".repeat(w));
  out.push(pad("TOTALT", fmt(args.totalOre)));
  out.push(pad("Betalt", args.paymentMethod));
  out.push("");
  out.push("Takk for handelen!".padStart((w + 18) / 2));
  out.push("");
  return out.join("\n");
}

function buildReceiptHtml(text: string, title: string): string {
  const safe = text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
    `<style>body{font-family:ui-monospace,Menlo,Consolas,monospace;background:#fff;color:#111;padding:24px}` +
    `pre{font-size:13px;line-height:1.4;white-space:pre-wrap;margin:0}</style></head>` +
    `<body><pre>${safe}</pre></body></html>`;
}

async function sendReceipt(req: PosPublicRequest, res: Response) {
  try {
    const schema = z.object({
      transactionId: z.string().min(1),
      email: z.string().email().optional(),
      phone: z.string().optional(),
    }).refine((v) => v.email || v.phone, { message: "email eller phone må oppgis" });
    const parsed = schema.parse(req.body);
    const t = req.posTerminal!;
    const [tx] = await db.select().from(posTransactions)
      .where(eq(posTransactions.id, parsed.transactionId)).limit(1);
    if (!tx) return res.status(404).json({ error: "Transaksjon ikke funnet" });
    if (tx.terminalId !== t.id) return res.status(403).json({ error: "Transaksjon tilhører annen terminal" });

    const lines = (tx.lines ?? []) as unknown as ReceiptLine[];
    const text = formatReceiptText({
      terminalName: t.name,
      location: t.location,
      txId: tx.id,
      createdAt: tx.createdAt,
      paymentMethod: tx.paymentMethod,
      lines,
      totalOre: tx.amountOre,
      currency: tx.currency,
    });

    const result: { email?: string; sms?: string } = {};

    if (parsed.email) {
      try {
        const { getResendClient } = await import("../email");
        const { client, fromEmail } = await getResendClient();
        const subject = `Kvittering ${t.name} – ${(tx.amountOre / 100).toFixed(2)} ${tx.currency}`;
        await client.emails.send({
          from: fromEmail,
          to: parsed.email,
          subject,
          html: buildReceiptHtml(text, subject),
          text,
        });
        result.email = "sent";
      } catch (err) {
        logger.warn(TAG, "Receipt email failed", { error: String(err) });
        result.email = "failed";
      }
    }

    if (parsed.phone) {
      try {
        const { sendDirectSms } = await import("../services/sms/dispatcher");
        const r = await sendDirectSms({
          to: parsed.phone,
          body: `Kvittering ${t.name}\nTotal: ${(tx.amountOre / 100).toFixed(2)} ${tx.currency}\n#${tx.id.slice(0, 8)}`,
          kind: "pos_receipt",
        });
        result.sms = r.status;
      } catch (err) {
        logger.warn(TAG, "Receipt SMS failed", { error: String(err) });
        result.sms = "failed";
      }
    }

    // Persistér hvilke kanaler kvitteringen ble sendt på.
    const newMeta = {
      ...(tx.metadata as Record<string, unknown> ?? {}),
      receiptSent: { ...result, at: new Date().toISOString() },
    };
    await db.update(posTransactions).set({ metadata: newMeta })
      .where(eq(posTransactions.id, tx.id));

    res.json({ ok: true, ...result, text });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function getReceiptText(req: PosPublicRequest, res: Response) {
  const t = req.posTerminal!;
  const [tx] = await db.select().from(posTransactions)
    .where(eq(posTransactions.id, req.params.id)).limit(1);
  if (!tx) return res.status(404).json({ error: "Transaksjon ikke funnet" });
  if (tx.terminalId !== t.id) return res.status(403).json({ error: "Transaksjon tilhører annen terminal" });
  const lines = (tx.lines ?? []) as unknown as ReceiptLine[];
  const text = formatReceiptText({
    terminalName: t.name,
    location: t.location,
    txId: tx.id,
    createdAt: tx.createdAt,
    paymentMethod: tx.paymentMethod,
    lines,
    totalOre: tx.amountOre,
    currency: tx.currency,
  });
  res.json({ text, transaction: tx });
}

async function stripeConnectionToken(req: PosPublicRequest, res: Response) {
  // Stripe Terminal SDK trenger en kortlivet connection_token for å koble til
  // en BBPOS/WisePOS-leser. Vi proksjerer til Stripe med server-key. PWA-en
  // bruker @stripe/terminal-js på klienten.
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) return res.status(503).json({ error: "Stripe Terminal ikke konfigurert" });
  try {
    const r = await fetch("https://api.stripe.com/v1/terminal/connection_tokens", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
    const json = await r.json() as { secret?: string; error?: { message?: string } };
    if (!r.ok || !json.secret) {
      return res.status(502).json({ error: json.error?.message ?? "Stripe-feil" });
    }
    res.json({ secret: json.secret });
  } catch (err) {
    res.status(502).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// Task #2495 — server-mediated Stripe Terminal PaymentIntent. Klienten
// (kiosk/POS) ber om en PaymentIntent for ønsket beløp, kjører
// `terminal.collectPaymentMethod` + `processPayment` mot leseren via
// @stripe/terminal-js, og henter status via `getStripePaymentIntent`
// før transaksjonen sendes til `/transactions`. Server-laget verifiserer
// alltid status mot Stripe på nytt før vi persisterer — vi stoler aldri
// på at klienten har "lov til å markere som betalt".
async function createStripePaymentIntent(req: PosPublicRequest, res: Response) {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) return res.status(503).json({ error: "Stripe Terminal ikke konfigurert" });
  try {
    const { amountOre, currency } = z.object({
      amountOre: z.number().int().positive(),
      currency: z.string().default("NOK"),
    }).parse(req.body);
    const t = req.posTerminal!;
    const body = new URLSearchParams();
    body.set("amount", String(amountOre));
    body.set("currency", currency.toLowerCase());
    body.append("payment_method_types[]", "card_present");
    body.set("capture_method", "automatic");
    body.set("metadata[terminal_id]", t.id);
    body.set("metadata[tenant_id]", t.tenantId ?? "");
    const r = await fetch("https://api.stripe.com/v1/payment_intents", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const json = await r.json() as { id?: string; client_secret?: string; status?: string; error?: { message?: string } };
    if (!r.ok || !json.id) return res.status(502).json({ error: json.error?.message ?? "Stripe-feil" });
    res.json({ id: json.id, clientSecret: json.client_secret, status: json.status });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function cancelStripePaymentIntent(req: PosPublicRequest, res: Response) {
  // Brukes av kiosk-PWA når kunden forlater terminalen midt i en
  // kort-flyt (60s inactivity-reset). Vi avbryter PaymentIntent-en
  // best-effort så Stripe ikke holder en åpen `requires_payment_method`-
  // intent som kan bli `succeeded` etter at UI-en er nullstilt.
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) return res.status(503).json({ error: "Stripe Terminal ikke konfigurert" });
  const id = String(req.params.id ?? "");
  if (!/^pi_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: "Ugyldig PaymentIntent-id" });
  const t = req.posTerminal!;
  try {
    // Verifiser ownership først så en terminal ikke kan kansellere
    // en annen terminal sin PaymentIntent.
    const lookup = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const lookupJson = await lookup.json() as { id?: string; metadata?: Record<string, string | undefined>; error?: { message?: string } };
    if (!lookup.ok || !lookupJson.id) return res.status(502).json({ error: lookupJson.error?.message ?? "Stripe-feil" });
    if (lookupJson.metadata?.terminal_id !== t.id) return res.status(403).json({ error: "PaymentIntent tilhører ikke denne terminalen" });
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ cancellation_reason: "abandoned" }),
    });
    const json = await r.json() as { id?: string; status?: string; error?: { message?: string } };
    // Stripe returnerer feil hvis intent allerede er succeeded/cancelled
    // — det er greit å rapportere som 200 fordi UI ikke har noe å gjøre.
    if (!r.ok && json.error?.message && !/cannot be canceled/i.test(json.error.message)) {
      return res.status(502).json({ error: json.error.message });
    }
    res.json({ id: json.id ?? id, status: json.status ?? "canceled" });
  } catch (err) {
    res.status(502).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function getStripePaymentIntent(req: PosPublicRequest, res: Response) {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) return res.status(503).json({ error: "Stripe Terminal ikke konfigurert" });
  const id = String(req.params.id ?? "");
  if (!/^pi_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: "Ugyldig PaymentIntent-id" });
  const t = req.posTerminal!;
  try {
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const json = await r.json() as {
      id?: string; status?: string; amount?: number; currency?: string;
      metadata?: Record<string, string | undefined>;
      error?: { message?: string };
    };
    if (!r.ok || !json.id) return res.status(502).json({ error: json.error?.message ?? "Stripe-feil" });
    // Terminal-ownership: status-endepunktet må være konsistent med
    // cancel/transactions — ellers kunne en terminal pollet en annen
    // terminal sin PaymentIntent ved å gjette pi_-id.
    if (json.metadata?.terminal_id !== t.id) return res.status(403).json({ error: "PaymentIntent tilhører ikke denne terminalen" });
    if (t.tenantId && json.metadata?.tenant_id && json.metadata.tenant_id !== t.tenantId) {
      return res.status(403).json({ error: "PaymentIntent tilhører ikke denne tenanten" });
    }
    res.json({ id: json.id, status: json.status, amount: json.amount, currency: json.currency });
  } catch (err) {
    res.status(502).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

interface StripeIntentVerification { ok: true; id: string; chargeId: string | null }
interface StripeIntentRejection { ok: false; error: string }

async function verifyStripePaymentIntent(
  id: string | undefined,
  expectedAmountOre: number,
  expectedCurrency: string,
  expectedTerminalId: string,
  expectedTenantId: string | null,
): Promise<StripeIntentVerification | StripeIntentRejection> {
  if (!id) return { ok: false, error: "stripe_payment_intent_id mangler — Stripe Terminal-betaling kan ikke registreres uten verifisert PaymentIntent" };
  if (!/^pi_[A-Za-z0-9_]+$/.test(id)) return { ok: false, error: "Ugyldig PaymentIntent-id" };
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) return { ok: false, error: "Stripe Terminal ikke konfigurert" };
  try {
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(id)}?expand[]=latest_charge`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const json = await r.json() as {
      id?: string; status?: string; amount?: number; currency?: string;
      metadata?: Record<string, string | undefined>;
      latest_charge?: { id?: string; status?: string; paid?: boolean } | string;
      error?: { message?: string };
    };
    if (!r.ok || !json.id) return { ok: false, error: json.error?.message ?? "Stripe-verifisering feilet" };
    if (json.status !== "succeeded") return { ok: false, error: `PaymentIntent har status "${json.status}" — kortet er ikke godkjent ennå` };
    if (typeof json.amount === "number" && json.amount !== expectedAmountOre) return { ok: false, error: `Beløp på Stripe (${json.amount}) matcher ikke transaksjonen (${expectedAmountOre})` };
    if (typeof json.currency === "string" && json.currency.toLowerCase() !== expectedCurrency.toLowerCase()) return { ok: false, error: `Valuta på Stripe (${json.currency}) matcher ikke transaksjonen (${expectedCurrency})` };
    // Tenant/terminal-ownership: PaymentIntent MÅ ha blitt opprettet
    // av denne terminalen. Forhindrer at en gyldig pi_-id fra én
    // terminal kan replays-brukes av en annen — selv innen samme tenant.
    const piTerminal = json.metadata?.terminal_id;
    const piTenant = json.metadata?.tenant_id;
    if (!piTerminal || piTerminal !== expectedTerminalId) {
      return { ok: false, error: "PaymentIntent tilhører ikke denne terminalen" };
    }
    if (expectedTenantId && piTenant && piTenant !== expectedTenantId) {
      return { ok: false, error: "PaymentIntent tilhører ikke denne tenanten" };
    }
    const charge = typeof json.latest_charge === "object" ? json.latest_charge : null;
    return { ok: true, id: json.id, chargeId: charge?.id ?? null };
  } catch (err) {
    return { ok: false, error: String(err instanceof Error ? err.message : err) };
  }
}

async function vippsCharge(req: PosPublicRequest, res: Response) {
  // Vipps i butikk: Vipps eCom QR / "Vipps på stedet". Reell integrasjon
  // krever Vipps Merchant API-credentials + agreement. Vi returnerer en
  // "challenge"-payload som PWA-en kan rendre som QR; staff bekrefter
  // betalingen manuelt fra terminalen før transaksjonen registreres.
  try {
    const schema = z.object({
      amountOre: z.number().int().positive(),
      reference: z.string().optional(),
    });
    const { amountOre, reference } = schema.parse(req.body);
    const t = req.posTerminal!;
    const ref = reference ?? `pos-${t.id.slice(0, 8)}-${Date.now()}`;
    // Stub: real impl ville kallt Vipps /epayments med staff-agreement.
    const challenge = `vipps://payment?amount=${amountOre}&ref=${encodeURIComponent(ref)}`;
    res.json({
      reference: ref,
      amountOre,
      qrPayload: challenge,
      // Polling-URL — PWA-en kan polle status, men i stub-modus
      // returnerer vi alltid `awaiting_confirmation` og staff må trykke "Bekreft".
      status: "awaiting_confirmation",
      note: process.env.VIPPS_CLIENT_ID
        ? "Vipps eCom konfigurert"
        : "Vipps mangler credentials — bekreft manuelt",
    });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function lookupProductByBarcode(req: PosPublicRequest, res: Response) {
  const terminal = req.posTerminal!;
  const barcode = String(req.query.barcode ?? "").trim();
  if (!barcode) return res.status(400).json({ error: "Mangler barcode" });
  try {
    const [inv] = await db.select({
      sku: productInventory.sku,
      productName: productInventory.productName,
      priceOre: productInventory.priceOre,
      productId: productInventory.productId,
      basePriceOre: products.basePriceOre,
      productTenantId: products.tenantId,
    })
      .from(productInventory)
      .leftJoin(products, eq(productInventory.productId, products.id))
      .where(eq(productInventory.sku, barcode))
      .limit(1);
    if (!inv) return res.status(404).json({ error: "Ikke funnet" });
    if (inv.productTenantId && terminal.tenantId && inv.productTenantId !== terminal.tenantId) {
      return res.status(404).json({ error: "Ikke funnet" });
    }
    const priceOre = inv.priceOre ?? inv.basePriceOre ?? 0;
    res.json({
      product: { id: inv.productId, name: inv.productName, sku: inv.sku },
      priceOre,
    });
  } catch (err) {
    logger.error(TAG, "lookupProductByBarcode failed", { error: String(err) });
    res.status(500).json({ error: "Intern feil" });
  }
}

export function registerPosPublicRoutes(app: Express) {
  app.get("/api/pos/public/me", requireTerminalAuth, getMe);
  app.post("/api/pos/public/pin/verify", requireTerminalAuth, verifyPin);
  app.post("/api/pos/public/shifts/open", requireTerminalAuth, openShiftPublic);
  app.post("/api/pos/public/shifts/:id/close", requireTerminalAuth, closeShiftPublic);
  app.post("/api/pos/public/transactions", requireTerminalAuth, recordTransactionPublic);
  app.get("/api/pos/public/transactions/:id/receipt", requireTerminalAuth, getReceiptText);
  app.post("/api/pos/public/receipt", requireTerminalAuth, sendReceipt);
  app.post("/api/pos/public/stripe/connection-token", requireTerminalAuth, stripeConnectionToken);
  app.post("/api/pos/public/stripe/payment-intents", requireTerminalAuth, createStripePaymentIntent);
  app.get("/api/pos/public/stripe/payment-intents/:id", requireTerminalAuth, getStripePaymentIntent);
  app.post("/api/pos/public/stripe/payment-intents/:id/cancel", requireTerminalAuth, cancelStripePaymentIntent);
  app.post("/api/pos/public/vipps/charge", requireTerminalAuth, vippsCharge);
  // Task #2443 — barcode/SKU-oppslag for kasse-PWA. Slår opp i
  // `product_inventory` (SKU = barcode/EAN ved import) og returnerer
  // navn + pris i øre. 404 hvis ikke funnet — kassen faller tilbake
  // til manuell input.
  app.get("/api/pos/public/products/lookup", requireTerminalAuth, lookupProductByBarcode);
  logger.info(TAG, "POS public routes registered");
}
